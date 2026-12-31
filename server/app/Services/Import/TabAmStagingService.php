<?php

namespace App\Services\Import;

use App\Domain\Money;
use App\Models\Category;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\TabamStagingPage;
use App\Models\TabamStagingRow;
use App\Models\TabamSeen;
use App\Models\User;
use App\Services\Catalog\ProductImporter;
use Illuminate\Support\Collection;

/**
 * Drives TAB.am runs over the PRIVATE staging dataset (supplied review evidence).
 *
 * A staging run is still a ProductImport + ProductImportRow set (§19 reuse, never
 * a fork): the queued job walks the staged rows in their stable dataset order,
 * ten eligible candidates per resumable group, and parks the import in
 * `awaiting_approval` for the same create-only approval action the live category
 * scan uses. Nothing here writes the catalog.
 *
 * Invariants this service is responsible for:
 *  - stable per-source identity: rows are keyed on the staging identity (canonical
 *    detail URL when verified, otherwise listing page + position), so a re-sort of
 *    the dataset never skips or double-processes unseen items;
 *  - the TAB code never identifies a product — colliding codes stay separate rows;
 *  - duplicate detection re-runs against the live database on every pass
 *    (case-insensitive SKU across products + variants, archived/soft-deleted);
 *  - ambiguity (missing article, conflicts, fresh DB matches, suggested parents)
 *    is HELD for manual resolution, never auto-promoted;
 *  - pause / cancel / retry are cooperative: the walk checks the stored flags
 *    between rows, keeps every partial review, and the atomic status claim means
 *    two workers can never walk the same run.
 */
final class TabAmStagingService
{
    public const RUN_STATUSES = ['queued', 'processing', 'paused', 'awaiting_approval', 'completed', 'failed', 'cancelled'];

    /**
     * A `processing` run whose claim is older than this has no live worker behind it
     * (crash, restart, failed job) and is safe to hand back to the queue.
     */
    private const STALE_CLAIM_MINUTES = 5;

    public function __construct(private readonly ProductImporter $importer) {}

    /**
     * Private staging overview for the admin UI: dataset counters, live duplicate
     * cross-check totals, preserved TAB-code collisions and per-section coverage
     * (declared listing cards vs staged rows — the accessory gap surfaces here).
     *
     * @return array<string, mixed>
     */
    public function status(): array
    {
        $byState = TabamStagingRow::query()
            ->selectRaw('state, count(*) as c')->groupBy('state')->pluck('c', 'state')->all();

        $collisions = TabamStagingRow::query()
            ->selectRaw('tab_code, count(*) as c')
            ->whereNotNull('tab_code')
            ->groupBy('tab_code')
            ->havingRaw('count(*) > 1')
            ->pluck('c', 'tab_code')
            ->all();

        // Coverage: declared page cards per section vs staged rows whose listing
        // page belongs to that section.
        $pageCards = TabamStagingPage::query()
            ->selectRaw('section, sum(cards) as declared, count(*) as pages')
            ->groupBy('section')->get();
        $stagedPerUrl = TabamStagingRow::query()
            ->selectRaw('source_page, count(*) as c')
            ->whereNotNull('source_page')
            ->groupBy('source_page')->pluck('c', 'source_page');
        $coverage = $pageCards->map(function (object $p) use ($stagedPerUrl): array {
            $found = (int) TabamStagingRow::query()
                ->whereNotNull('source_page')
                ->whereIn('source_page', TabamStagingPage::query()->where('section', $p->section)->pluck('url')->all())
                ->count();

            return [
                'section' => $p->section,
                'pages' => (int) $p->pages,
                'declaredCards' => (int) $p->declared,
                'stagedRows' => $found,
                'gap' => max(0, (int) $p->declared - $found),
            ];
        })->all();

        return [
            'stagedAt' => TabamStagingRow::query()->orderByDesc('updated_at')->first()?->updated_at?->toIso8601String(),
            'rowsRetained' => array_sum($byState),
            'candidates' => (int) ($byState['candidate'] ?? 0),
            'held' => (int) ($byState['review'] ?? 0),
            'existing' => (int) ($byState['existing'] ?? 0),
            'distinctTabCodes' => (int) TabamStagingRow::query()->whereNotNull('tab_code')->distinct()->count('tab_code'),
            'collidingTabCodes' => $collisions,
            'dbMatches' => (int) TabamStagingRow::query()->whereNotNull('db_check')->count(),
            'noDetailUrl' => (int) TabamStagingRow::query()->whereNull('source_url')->count(),
            'listingPages' => (int) TabamStagingPage::query()->count(),
            'declaredCards' => (int) TabamStagingPage::query()->sum('cards'),
            'coverage' => $coverage,
            'batchSize' => (int) config('lumex.catalog.tabam.batch_size', 10),
            'markupPercent' => (int) config('lumex.catalog.tabam.markup_percent', 40),
            'approvalCap' => (int) config('lumex.catalog.tabam.batch_size', 10) * 4,
        ];
    }

    /**
     * Server-side paginated staging table for the ALL tab — the durable offline
     * view that works with any supplier connectivity. Rows carry only what the
     * private dataset verified plus real reconciled values (detail URL, image);
     * nothing is fabricated. Cost-bearing figures are present only for actors
     * holding products.costPrice (§6), and the proposed selling price is computed
     * through the same server money authority the preview/persist path uses, so
     * the table and the queued group can never disagree.
     *
     * @param  array{q?: string|null, state?: string|null, category?: int|null, url?: string|null, page?: int, per_page?: int}  $filters
     * @return array{data: list<array<string, mixed>>, total: int, page: int, perPage: int, run: array<string, mixed>|null}
     */
    public function rows(array $filters, bool $canCost): array
    {
        $markup = (int) config('lumex.catalog.tabam.markup_percent', 40);
        $page = max(1, (int) ($filters['page'] ?? 1));
        $perPage = min(100, max(5, (int) ($filters['per_page'] ?? 25)));

        $run = $this->openRun();
        $preview = $run !== null
            ? $run->rows()->get(['id', 'source_ref', 'review_state', 'status'])
                ->mapWithKeys(fn ($r) => [(string) $r->source_ref => [
                    'importRowId' => (string) $r->id,
                    'reviewState' => (string) ($r->review_state ?? 'eligible'),
                    'status' => (string) $r->status,
                ]])->all()
            : [];

        $query = TabamStagingRow::query()
            ->when(($filters['state'] ?? null) === 'candidate', fn ($q) => $q->where('state', 'candidate'))
            ->when(($filters['state'] ?? null) === 'review', fn ($q) => $q->where('state', 'review'))
            ->when(($filters['state'] ?? null) === 'existing', fn ($q) => $q->where('state', 'existing'))
            ->when(($filters['category'] ?? null) !== null, fn ($q) => $q->where('category_hint_id', (int) $filters['category']))
            // The source section is present on every staged row, so the category filter
            // works on the whole dataset; `category` (a resolved LUMEX hint) only exists
            // for the minority of sections that have a counterpart in our tree.
            ->when(trim((string) ($filters['section'] ?? '')) !== '', fn ($q) => $q->where('category_name', trim((string) $filters['section'])))
            ->when(($filters['url'] ?? null) === 'missing', fn ($q) => $q->whereNull('source_url'))
            ->when(($filters['url'] ?? null) === 'resolved', fn ($q) => $q->whereNotNull('source_url'))
            ->when(($filters['q'] ?? null) !== null && trim((string) $filters['q']) !== '', function ($q) use ($filters) {
                $like = '%'.str_replace(['%', '_'], ['\%', '\_'], trim((string) $filters['q'])).'%';
                $q->where(fn ($w) => $w
                    ->where('sku', 'like', $like)
                    ->orWhere('tab_code', 'like', $like)
                    ->orWhere('name_hy', 'like', $like)
                    ->orWhere('name_ru', 'like', $like)
                    ->orWhere('brand_name', 'like', $like));
            });

        $total = (clone $query)->count();
        $rows = $query->orderBy('row_index')->forPage($page, $perPage)->get();

        $data = [];
        foreach ($rows as $row) {
            $key = $this->keyFor($row);
            $proposed = null;
            if ($row->cost_minor !== null && $row->cost_minor > 0) {
                $costMoney = Money::fromMinorUnits((int) $row->cost_minor);
                $proposed = intdiv($costMoney->add($costMoney->percentOf($markup * 100))->minorUnits, 100);
            }

            $data[] = [
                'id' => (int) $row->id,
                'rowIndex' => (int) $row->row_index,
                'batchNo' => $row->batch_no,
                'tabCode' => $row->tab_code,
                'sku' => $row->sku,
                'nameHy' => $row->name_hy,
                'nameRu' => $row->name_ru,
                'brand' => $row->brand_name,
                'categoryName' => $row->category_name,
                'categoryHintId' => $row->category_hint_id,
                'sourceUrl' => $row->source_url,
                'imageUrl' => $row->image_url,
                'enrichError' => $row->enrich_error,
                'parentSku' => $row->parent_sku,
                'colorHy' => $row->color_hy,
                'state' => $row->state,
                'reason' => $row->reason,
                'conflictFlags' => (array) ($row->conflict_flags ?? []),
                'dbMatch' => $row->db_check !== null,
                'priceAmd' => $proposed,
                'costAmd' => $canCost && $row->cost_minor !== null ? intdiv((int) $row->cost_minor, 100) : null,
                'listAmd' => $canCost && $row->list_minor !== null ? intdiv((int) $row->list_minor, 100) : null,
                'preview' => $preview[$key] ?? null,
            ];
        }

        $runOut = null;
        if ($run !== null) {
            $state = (array) $run->source_state;
            $runOut = [
                'id' => (string) $run->id,
                'status' => (string) $run->status,
                'cursor' => (int) ($state['cursor'] ?? 0),
                'groupsDone' => (int) ($state['groups_done'] ?? 0),
                'eligibleTotal' => (int) ($state['eligible_total'] ?? 0),
                'heldTotal' => (int) ($state['held_total'] ?? 0),
                'skippedTotal' => (int) ($state['skipped_total'] ?? 0),
                'paused' => (bool) ($state['paused'] ?? false),
                'cancelled' => (bool) ($state['cancelled'] ?? false),
                'exhausted' => (bool) ($state['exhausted'] ?? false),
                'lastError' => $state['last_error'] ?? null,
            ];
        }

        return [
            'data' => $data,
            // Filter facet: the TAB.am sections actually present in the staged dataset,
            // so the table filter is driven by real data rather than the whole tree.
            // `hintId` is carried for information only and is null when a section has no
            // resolved LUMEX counterpart — never guessed here.
            'categories' => TabamStagingRow::query()
                ->selectRaw('category_name as name, count(*) as c, min(category_hint_id) as hint_id')
                ->whereNotNull('category_name')
                ->groupBy('category_name')
                ->orderBy('category_name')
                ->limit(200)
                ->get()
                ->map(fn ($r) => [
                    'id' => (string) $r->name,
                    'name' => (string) $r->name,
                    'count' => (int) $r->c,
                    'hintId' => $r->hint_id !== null ? (int) $r->hint_id : null,
                ])
                ->all(),
            'total' => $total,
            'page' => $page,
            'perPage' => $perPage,
            'run' => $runOut,
        ];
    }

    /**
     * The single open (or most recent still-pending) staging run the table should
     * attach preview state to — the same query startRun() guards on.
     */
    public function openRun(): ?ProductImport
    {
        return ProductImport::query()
            ->where('source_kind', 'tabam')
            ->where('source_state->pipeline', 'staging')
            ->whereIn('status', ['queued', 'processing', 'paused', 'awaiting_approval'])
            ->latest('id')
            ->first();
    }

    /**
     * Open (or continue is never implicit here — see {@see control()}) a resumable
     * staging run. One durable import per run; the queue walks it in groups.
     *
     * @param  array{section?: string|null}  $filters
     */
    public function startRun(User $actor, array $filters = []): ProductImport
    {
        $existing = ProductImport::query()
            ->where('source_kind', 'tabam')
            ->where('source_state->pipeline', 'staging')
            ->whereIn('status', ['queued', 'processing', 'paused', 'awaiting_approval'])
            ->latest('id')
            ->first();
        if ($existing !== null) {
            // One open staging run at a time — the UI continues it instead of
            // spawning a second walk with a competing cursor. "Continue" must be
            // real: a run that is idle (awaiting_approval) or whose worker claim
            // has gone stale (crashed mid-batch) is re-queued and dispatched, so
            // the button can never answer with a silent no-op. A live claim is
            // left untouched, otherwise two workers would walk one cursor.
            $state = (array) $existing->source_state;
            $paused = ($state['paused'] ?? false) === true;
            $staleClaim = $existing->status === 'processing'
                && ($existing->started_at === null || $existing->started_at->lt(now()->subMinutes(self::STALE_CLAIM_MINUTES)));

            if (! $paused && ($existing->status === 'awaiting_approval' || $staleClaim)) {
                $existing->forceFill(['status' => 'queued'])->save();
                \App\Jobs\ProcessTabAmStagingBatch::dispatch((int) $existing->id);
            }

            return $existing->fresh();
        }

        $import = $this->createRun($actor, array_filter($filters));

        \App\Jobs\ProcessTabAmStagingBatch::dispatch((int) $import->id);

        return $import;
    }

    /**
     * Open the single durable staging run record without dispatching a walk.
     */
    private function createRun(User $actor, array $filters = []): ProductImport
    {
        return ProductImport::query()->create([
            'filename' => 'tabam:staging:catalog-review',
            'format' => 'tabam',
            'mode' => 'create',
            'kind' => 'products',
            'status' => 'queued',
            'source_kind' => 'tabam',
            'source_url' => 'staging://catalog-review',
            'source_state' => [
                'pipeline' => 'staging',
                'mode' => 'all',
                'cursor' => 0,
                'paused' => false,
                'cancelled' => false,
                'exhausted' => false,
                'groups_done' => 0,
                'eligible_total' => 0,
                'skipped_total' => 0,
                'held_total' => 0,
                'filters' => $filters,
            ],
            'disk' => 'private',
            'initiated_by' => $actor->id,
        ]);
    }

    /**
     * Prepare an explicit operator selection for review through the SAME classify +
     * persist path the queued group walk uses: one identity, one duplicate rule,
     * one money computation, so a hand-picked batch and an automatic group can
     * never disagree or duplicate each other. Already-persisted identities simply
     * return their existing review row. No catalog write happens here — approval
     * stays a separate, deliberate verb (§14).
     *
     * @param  list<int>  $stagingIds
     * @return array{rows: list<array<string, mixed>>, prepared: int, run: string}
     */
    public function stageSelected(User $actor, array $stagingIds): array
    {
        $ids = array_values(array_unique(array_filter(array_map(static fn ($v) => (int) $v, $stagingIds))));
        if ($ids === []) {
            throw new \App\Exceptions\ApiException(422, 'TABAM_SELECTION_EMPTY', __('catalog.errors.TABAM_SELECTION_EMPTY'));
        }
        $cap = (int) config('lumex.catalog.tabam.batch_size', 10) * 4;
        if (count($ids) > $cap) {
            throw new \App\Exceptions\ApiException(422, 'TABAM_SELECTION_TOO_LARGE', __('catalog.errors.TABAM_SELECTION_TOO_LARGE'));
        }

        $markup = (int) config('lumex.catalog.tabam.markup_percent', 40);
        $import = $this->openRun() ?? $this->createRun($actor);
        $persisted = $import->rows()->whereNotNull('source_ref')->pluck('source_ref')->flip();
        $rowNumber = (int) $import->rows()->max('row_number');
        $out = [];
        $prepared = 0;

        foreach (TabamStagingRow::query()->whereIn('id', $ids)->orderBy('row_index')->get() as $row) {
            $key = $this->keyFor($row);
            if (isset($persisted[$key])) {
                $existingRow = $import->rows()->where('source_ref', $key)->first(['id', 'review_state', 'status']);
                $out[] = [
                    'stagingId' => (int) $row->id,
                    'importRowId' => (string) $existingRow?->id,
                    'reviewState' => (string) ($existingRow?->review_state ?? 'eligible'),
                    'status' => (string) ($existingRow?->status ?? 'pending'),
                    'reused' => true,
                ];
                continue;
            }

            $outcome = $this->classify($row, $import, $markup, ++$rowNumber, $persisted);
            $persisted[$key] = true;
            $prepared++;
            $made = $import->rows()->where('source_ref', $key)->first(['id', 'review_state', 'status']);
            $out[] = [
                'stagingId' => (int) $row->id,
                'importRowId' => (string) $made?->id,
                'reviewState' => $outcome,
                'status' => (string) ($made?->status ?? 'pending'),
                'reused' => false,
            ];
        }

        // Totals are recomputed from the persisted rows so the run readout stays
        // truthful for both walkers; the status is left untouched on purpose —
        // flipping a live 'queued'/'processing' claim would wedge the worker.
        $state = (array) $import->fresh()->source_state;
        $state['prepared_total'] = (int) ($state['prepared_total'] ?? 0) + $prepared;
        $import->forceFill([
            'source_state' => $state,
            'total_rows' => (int) $import->rows()->count(),
        ])->save();

        return ['rows' => $out, 'prepared' => $prepared, 'run' => (string) $import->id];
    }

    /**
     * Cooperative run control. Every transition is a compare-and-set on the stored
     * status so a control verb can never race with a live worker.
     *
     * @return array{ok: bool, status: string, reason?: string}
     */
    public function control(ProductImport $import, string $action): array
    {
        $state = (array) $import->source_state;
        if (($state['pipeline'] ?? '') !== 'staging') {
            return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'not_a_staging_run'];
        }

        switch ($action) {
            case 'pause':
                if (! in_array($import->status, ['queued', 'processing'], true)) {
                    return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'not_running'];
                }
                $state['paused'] = true;
                $import->forceFill(['source_state' => $state])->save();
                if ($import->status === 'queued') {
                    $import->forceFill(['status' => 'paused'])->save();
                }

                return ['ok' => true, 'status' => (string) $import->fresh()->status];

            case 'resume':
                if ($import->status !== 'paused') {
                    return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'not_paused'];
                }
                $state['paused'] = false;
                $import->forceFill(['source_state' => $state, 'status' => 'queued'])->save();
                \App\Jobs\ProcessTabAmStagingBatch::dispatch((int) $import->id);

                return ['ok' => true, 'status' => 'queued'];

            case 'cancel':
                if (in_array($import->status, ['completed', 'cancelled'], true)) {
                    return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'terminal'];
                }
                $state['cancelled'] = true;
                $state['paused'] = false;
                $import->forceFill(['source_state' => $state])->save();
                // Only a live worker needs the flag; every other state settles
                // immediately. Preview rows are retained either way.
                if ($import->status !== 'processing') {
                    $import->forceFill(['status' => 'cancelled'])->save();
                }

                return ['ok' => true, 'status' => (string) $import->fresh()->status];

            case 'retry':
                // Also releases a stale 'processing' claim after a crashed worker;
                // identity-keyed idempotency keeps the resumed walk duplicate-free.
                if (! in_array($import->status, ['failed', 'paused', 'processing'], true)) {
                    return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'not_retryable'];
                }
                $state['paused'] = false;
                $import->forceFill(['source_state' => $state, 'status' => 'queued'])->save();
                \App\Jobs\ProcessTabAmStagingBatch::dispatch((int) $import->id);

                return ['ok' => true, 'status' => 'queued'];

            case 'next':
                // Continue the same durable run after a group was approved/reviewed.
                if ($import->status !== 'awaiting_approval') {
                    return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'not_awaiting'];
                }
                if (($state['exhausted'] ?? false) === true) {
                    $import->forceFill(['status' => 'completed'])->save();

                    return ['ok' => true, 'status' => 'completed'];
                }
                $import->forceFill(['status' => 'queued'])->save();
                \App\Jobs\ProcessTabAmStagingBatch::dispatch((int) $import->id);

                return ['ok' => true, 'status' => 'queued'];

            default:
                return ['ok' => false, 'status' => (string) $import->status, 'reason' => 'unknown_action'];
        }
    }

    /**
     * Walk the staging set from the stored cursor until one group of eligible
     * candidates is collected, a cooperative flag stops us, or the dataset is
     * exhausted. Idempotent: already-persisted identities are skipped, so queue
     * retries and re-dispatch never duplicate preview rows.
     *
     * @return array{eligible: int, skipped: int, held: int, stopped: string}
     */
    public function runNextGroup(ProductImport $import): array
    {
        $cfg = (array) config('lumex.catalog.tabam');
        $batch = max(1, (int) ($cfg['batch_size'] ?? 10));
        $markup = (int) ($cfg['markup_percent'] ?? 40);

        $state = (array) $import->source_state;
        $cursor = (int) ($state['cursor'] ?? 0);
        $filters = (array) ($state['filters'] ?? []);
        // Baseline totals captured once; per-row progress writes are absolute.
        $baseline = [
            'groups_done' => (int) ($state['groups_done'] ?? 0),
            'eligible_total' => (int) ($state['eligible_total'] ?? 0),
            'skipped_total' => (int) ($state['skipped_total'] ?? 0),
            'held_total' => (int) ($state['held_total'] ?? 0),
        ];

        $persisted = $import->rows()->whereNotNull('source_ref')->pluck('source_ref')->flip();

        $sectionUrls = isset($filters['section'])
            ? TabamStagingPage::query()->where('section', (string) $filters['section'])->pluck('url')->all()
            : null;

        $eligible = $skipped = $held = 0;
        $stopped = 'exhausted';
        $rowNumber = (int) $import->rows()->max('row_number');

        while (true) {
            /** @var Collection<int, TabamStagingRow> $batchRows */
            $batchRows = TabamStagingRow::query()
                ->when($sectionUrls !== null, fn ($q) => $q->whereIn('source_page', $sectionUrls))
                ->where('row_index', '>=', $cursor)
                ->orderBy('row_index')
                ->limit(200)
                ->get();

            if ($batchRows->isEmpty()) {
                break;
            }

            foreach ($batchRows as $row) {
                // Cooperative stop between rows — partial review is always retained.
                $fresh = (array) $import->fresh()->source_state;
                if (($fresh['cancelled'] ?? false) === true) {
                    $import->forceFill([
                        'status' => 'cancelled',
                        'source_state' => $this->withTotals($fresh, $baseline, $cursor, $eligible, $skipped, $held),
                    ])->save();

                    return ['eligible' => $eligible, 'skipped' => $skipped, 'held' => $held, 'stopped' => 'cancelled'];
                }
                if (($fresh['paused'] ?? false) === true) {
                    $import->forceFill([
                        'status' => 'paused',
                        'source_state' => $this->withTotals($fresh, $baseline, (int) $row->row_index, $eligible, $skipped, $held),
                    ])->save();

                    return ['eligible' => $eligible, 'skipped' => $skipped, 'held' => $held, 'stopped' => 'paused'];
                }

                $cursor = (int) $row->row_index + 1;

                $key = $this->keyFor($row);
                if (isset($persisted[$key])) {
                    continue; // this run already reviewed the identity
                }

                $outcome = $this->classify($row, $import, $markup, ++$rowNumber, $persisted);
                $persisted[$key] = true;

                if ($outcome === 'eligible') {
                    $eligible++;
                } elseif ($outcome === 'skipped_match') {
                    $skipped++;
                } else {
                    $held++;
                }

                // Persist progress after every row so pause/cancel/crash resumes
                // exactly where the walk stopped. The fresh read is the base so a
                // control flag set mid-row is never clobbered by a stale copy.
                $import->forceFill([
                    'source_state' => $this->withTotals($fresh, $baseline, $cursor, $eligible, $skipped, $held),
                    'total_rows' => (int) $import->rows()->count(),
                ])->save();

                if ($eligible >= $batch) {
                    $stopped = 'batch_complete';
                    break 2;
                }
            }
        }

        $finalState = $this->withTotals($state, $baseline, $cursor, $eligible, $skipped, $held);
        $finalState['exhausted'] = $stopped === 'exhausted';
        $import->forceFill([
            'status' => $stopped === 'exhausted' && $eligible === 0 ? 'completed' : 'awaiting_approval',
            'source_state' => $finalState,
            'total_rows' => (int) $import->rows()->count(),
        ])->save();

        return ['eligible' => $eligible, 'skipped' => $skipped, 'held' => $held, 'stopped' => $stopped];
    }

    /**
     * Absolute totals for this group layered onto the captured baseline. The
     * stored cooperative flags from the fresh read ($live) always win.
     *
     * @param  array<string, mixed>  $live
     * @param  array{groups_done: int, eligible_total: int, skipped_total: int, held_total: int}  $baseline
     * @return array<string, mixed>
     */
    private function withTotals(array $live, array $baseline, int $cursor, int $eligible, int $skipped, int $held): array
    {
        $live['cursor'] = $cursor;
        $live['groups_done'] = $baseline['groups_done'] + ($eligible > 0 ? 1 : 0);
        $live['eligible_total'] = $baseline['eligible_total'] + $eligible;
        $live['skipped_total'] = $baseline['skipped_total'] + $skipped;
        $live['held_total'] = $baseline['held_total'] + $held;

        return $live;
    }

    /**
     * Classify + persist one staging row as a preview product_import_row.
     * The payload shape is identical to the live category scan so the single
     * create-only approval action serves both sources.
     *
     * @param  \Illuminate\Support\Collection<string, true>  $persisted
     */
    private function classify(TabamStagingRow $row, ProductImport $import, int $markup, int $rowNumber, $persisted): string
    {
        $identity = $this->keyFor($row);
        $flags = (array) ($row->conflict_flags ?? []);

        // Cross-run dedup: already created or matched under this source identity.
        if (TabamSeen::query()->where('source_url', $identity)->whereIn('state', ['created', 'match'])->exists()) {
            $this->persist($row, $import, $rowNumber, 'skipped_match', $markup, ['matched_kind' => 'seen', 'archived' => false], $identity);

            return 'skipped_match';
        }

        // Fresh live duplicate cross-check on every pass (never trust the CSV era).
        $dup = $row->sku !== null && $row->sku !== '' ? $this->importer->duplicateTarget($row->sku) : null;
        if ($dup !== null) {
            $this->persist($row, $import, $rowNumber, 'skipped_match', $markup, $dup, $identity);

            return 'skipped_match';
        }

        if ($row->state === 'existing') {
            $this->persist($row, $import, $rowNumber, 'skipped_match', $markup, ['matched_kind' => 'csv', 'archived' => false], $identity);

            return 'skipped_match';
        }

        $heldReasons = array_values(array_filter([
            $row->state === 'review' ? 'csv_review' : null,
            in_array('missing_article', $flags, true) || ($row->sku === null || $row->sku === '') ? 'missing_article' : null,
            in_array('tab_code_collides', $flags, true) ? 'tab_code_collides' : null,
            in_array('db_match_new', $flags, true) ? 'db_match_new' : null,
            in_array('price_drift', $flags, true) ? 'price_drift' : null,
            in_array('category_hint_invalid', $flags, true) ? 'category_hint_invalid' : null,
            in_array('brand_hint_invalid', $flags, true) ? 'brand_hint_invalid' : null,
        ]));

        if ($heldReasons !== []) {
            // Ambiguity is held for manual resolution — never auto-promoted.
            $this->persist($row, $import, $rowNumber, 'needs_review', $markup, ['reason' => $heldReasons, 'csv_reason' => $row->reason], $identity);

            return 'needs_review';
        }

        $this->persist($row, $import, $rowNumber, 'eligible', $markup, [], $identity);

        return 'eligible';
    }

    /**
     * The run-stable dedup key for a staging row: the canonical detail URL when
     * the CSV supplies one, otherwise the sha1 staging identity. This is exactly
     * what is persisted into `source_ref`, so a resumed/retried walk recognises
     * its own previously persisted rows and never duplicates them.
     */
    private function keyFor(TabamStagingRow $row): string
    {
        return (string) ($row->source_url ?: $row->identity);
    }

    private function persist(TabamStagingRow $row, ProductImport $import, int $rowNumber, string $reviewState, int $markup, array $note, string $sourceRef): void
    {
        $fields = [
            'sku' => (string) ($row->sku ?? ''),
            'name_hy' => (string) ($row->name_hy ?? $row->sku ?? ''),
            'name_ru' => (string) ($row->name_ru ?? $row->name_hy ?? $row->sku ?? ''),
            'manufacturerModel' => (string) ($row->sku ?? ''),
            'category' => $row->category_hint_id !== null && Category::query()->whereKey($row->category_hint_id)->exists() ? (string) $row->category_hint_id : null,
            'category_id' => $row->category_hint_id !== null && Category::query()->whereKey($row->category_hint_id)->exists() ? $row->category_hint_id : null,
            'brand' => $row->brand_name,
            'sourceUrl' => $row->source_url,
        ];
        $meta = [
            'tab_code' => $row->tab_code,
            'staging_identity' => $row->identity,
            'parent_sku' => $row->parent_sku,          // suggestion only; confirmed at approval
            'color_hy' => $row->color_hy,
            'color_ru' => $row->color_ru,
            'source_position' => $row->position,
            'batch_no' => $row->batch_no,
            'tab_list_amd' => $row->list_minor !== null ? $row->list_minor / 100 : null,
            'csv_price_amd' => $row->price_minor !== null ? $row->price_minor / 100 : null,
            'images' => $row->image_url !== null ? [$row->image_url] : [], // real reconciled gallery only; never fabricated
            'description_hy' => $row->description_hy,
            'description_ru' => $row->description_ru,
            'note' => $note,
        ];

        // Cost = the TAB displayed discounted AMD price (no additional 10%);
        // price = cost × (100+markup)% through the server money authority, so the
        // integer-minor rounding shown in preview IS the server's result.
        if ($reviewState === 'eligible' && $row->cost_minor !== null && $row->cost_minor > 0) {
            $costMoney = Money::fromMinorUnits((int) $row->cost_minor);
            $priceMoney = $costMoney->add($costMoney->percentOf($markup * 100));
            $fields['costPrice'] = $costMoney->toString();
            $fields['price'] = $priceMoney->toString();
            $meta['markup_percent'] = $markup;
            $meta['raw_price'] = $priceMoney->toString();
        }

        ProductImportRow::query()->create([
            'product_import_id' => $import->id,
            'row_number' => $rowNumber,
            'sku' => $row->sku,
            'source_ref' => $sourceRef,
            'tab_code' => $row->tab_code,
            'parent_sku' => $row->parent_sku,
            'review_state' => $reviewState,
            'status' => 'pending',
            'payload' => ['fields' => array_filter($fields, static fn ($v) => $v !== null && $v !== ''), 'attributes' => [], 'meta' => $meta],
        ]);
    }
}
