<?php

namespace App\Services\Import;

use App\Exceptions\TabAmFetchException;
use App\Jobs\TabAmReconcileBatch;
use App\Models\TabamReconcileProgress;
use App\Models\TabamStagingPage;
use App\Models\TabamStagingRow;
use Illuminate\Support\Str;

/**
 * Reconciles the private staging dataset against the live public TAB.am listings.
 *
 * Two durable, resumable phases run in chunks on the imports queue:
 *
 *  1. listing — every stored listing page is fetched once; its product cards are
 *     parsed in displayed order and matched to the staged rows of that page using
 *     identity evidence (TAB code is necessary but NEVER sufficient — it must be
 *     corroborated by price, brand/SKU tokens or listing position). Only a unique,
 *     corroborated match is persisted as the row's detail URL; ambiguous or drifted
 *     cards are counted and left untouched. URLs are never fabricated.
 *  2. enrich  — rows with a resolved URL get their real detail page: first gallery
 *     image, missing descriptions and brand. A refused/unreachable page records the
 *     exact failure reason on the row (enrich_error) and the pipeline cursor still
 *     advances, so one blocked page can never wedge the walk.
 *
 * All progress lives in the single durable TabamReconcileProgress row: cancel is
 * cooperative between chunks, counters survive worker restarts, and a finished or
 * cancelled walk can simply be started again to retry whatever stayed unresolved.
 * Nothing in this service writes catalog data.
 */
final class TabAmReconcileService
{
    /** Cards scanned around the declared position when corroborating a match. */
    private const POSITION_WINDOW = 6;

    /**
     * The walk touches the durable row on every chunk, so this row is also its
     * heartbeat. "running" older than this has no live job behind it (worker
     * restart, killed chunk, failed dispatch) and must be reclaimable — otherwise
     * start() would answer with a silent no-op forever.
     */
    private const STALE_HEARTBEAT_MINUTES = 3;

    public function __construct(
        private readonly TabAmFetchGuard $guard,
        private readonly TabAmExtractor $extractor,
    ) {}

    /**
     * Public-safe pipeline readout for the admin UI: durable state merged over live
     * dataset totals. Carries the exact last failure reason when supplier access
     * broke the walk — the UI surfaces it verbatim instead of failing silently.
     *
     * @return array<string, mixed>
     */
    public function snapshot(): array
    {
        $st = TabamReconcileProgress::current();

        return [
            'running' => (bool) ($st['running'] ?? false),
            'phase' => (string) ($st['phase'] ?? 'idle'),
            'cancelRequested' => (bool) ($st['cancelled'] ?? false),
            'pagesTotal' => (int) TabamStagingPage::query()->count(),
            'pagesDone' => (int) ($st['pages_done'] ?? 0),
            'urlsResolved' => (int) TabamStagingRow::query()->whereNotNull('source_url')->count(),
            'urlsMissing' => (int) TabamStagingRow::query()->whereNull('source_url')->count(),
            'ambiguous' => (int) ($st['ambiguous'] ?? 0),
            'enriched' => (int) TabamStagingRow::query()->whereNotNull('enriched_at')->count(),
            'enrichPending' => (int) TabamStagingRow::query()->whereNotNull('source_url')->whereNull('enriched_at')->count(),
            'enrichFailed' => (int) ($st['enrich_failed'] ?? 0),
            'lastError' => $st['last_error'] ?? null,
            'startedAt' => $st['started_at'] ?? null,
        ];
    }

    /**
     * Open (or re-open) the walk. A second call while running is a no-op — the one
     * durable progress row is the single source of truth, so no competing pipeline
     * can ever start. Re-dispatching after completion retries unresolved rows.
     *
     * @return array<string, mixed>
     */
    public function start(): array
    {
        $st = TabamReconcileProgress::current();
        $progress = TabamReconcileProgress::query()->find(1);
        $stale = $progress !== null && $progress->updated_at !== null
            && $progress->updated_at->lt(now()->subMinutes(self::STALE_HEARTBEAT_MINUTES));
        if (($st['running'] ?? false) === true && ! $stale) {
            return $this->snapshot();
        }

        // A finished walk kept every counter, so restarting it continues the
        // enrichment pass instead of throwing away the listing work. A walk that
        // never got past a stopped phase is picked up exactly where it died.
        $phase = (string) ($st['phase'] ?? 'idle');
        // A walk that already covered every stored page rests in `enrich`, so the rows
        // that stayed unresolved would never be looked at again. Re-entering `listing` is
        // cheap: listingChunk skips every page whose staged rows are all resolved, so the
        // re-walk fetches only the handful of pages that still hold a gap.
        $retryListing = $phase !== 'listing'
            && TabamStagingRow::query()->whereNull('source_url')->exists();

        TabamReconcileProgress::patch([
            'running' => true,
            'cancelled' => false,
            'phase' => ($retryListing || ! in_array($phase, ['listing', 'enrich'], true)) ? 'listing' : $phase,
            'pages_done' => $retryListing ? 0 : (int) ($st['pages_done'] ?? 0),
            'ambiguous' => $retryListing ? 0 : (int) ($st['ambiguous'] ?? 0),
            'last_error' => null,
            'started_at' => now()->toIso8601String(),
        ]);

        TabAmReconcileBatch::dispatch();

        return $this->snapshot();
    }

    /**
     * Cooperative cancel: the flag lands in the durable state and the walk stops
     * between chunks/rows, keeping everything resolved so far.
     *
     * @return array<string, mixed>
     */
    public function cancel(): array
    {
        $st = TabamReconcileProgress::current();
        if (($st['running'] ?? false) !== true) {
            return $this->snapshot();
        }
        TabamReconcileProgress::patch(['cancelled' => true]);

        return $this->snapshot();
    }

    /**
     * Run one bounded chunk and re-dispatch while work remains. Termination is
     * cursor-driven (not “anything still null”-driven) so permanently failing rows
     * end the pass instead of spinning the queue forever.
     *
     * @return array{done: bool, cancelled: bool, resolved: int, enriched: int}
     */
    public function runChunk(int $listingPages = 4, int $enrichRows = 8): array
    {
        $state = TabamReconcileProgress::current();
        if (($state['running'] ?? false) !== true) {
            return ['done' => true, 'cancelled' => false, 'resolved' => 0, 'enriched' => 0];
        }
        if (($state['cancelled'] ?? false) === true) {
            TabamReconcileProgress::patch(['running' => false, 'phase' => 'cancelled']);

            return ['done' => true, 'cancelled' => true, 'resolved' => 0, 'enriched' => 0];
        }

        $resolved = 0;
        $enriched = 0;
        $more = true;

        if (($state['phase'] ?? 'listing') === 'listing') {
            $resolved = $this->listingChunk($listingPages, $state);
        } else {
            ['enriched' => $enriched, 'exhausted' => $more] = $this->enrichChunk($enrichRows);
            $more = ! $more;
            if (! $more) {
                TabamReconcileProgress::patch(['phase' => 'enriched_done']);
            }
        }

        if ($more) {
            TabAmReconcileBatch::dispatch();
        } else {
            TabamReconcileProgress::patch(['running' => false, 'phase' => 'idle']);
        }

        return ['done' => ! $more, 'cancelled' => false, 'resolved' => $resolved, 'enriched' => $enriched];
    }

    /**
     * Walk the next bounded slice of listing pages and resolve card URLs.
     *
     * @param  array<string, mixed>  $state
     */
    private function listingChunk(int $limit, array $state): int
    {
        $pages = TabamStagingPage::query()->orderBy('id')->pluck('url')->values();
        $cursor = (int) ($state['pages_done'] ?? 0);
        $resolved = 0;
        $ambiguous = (int) ($state['ambiguous'] ?? 0);
        $lastError = $state['last_error'] ?? null;

        foreach ($pages->slice($cursor, $limit) as $pageUrl) {
            if ((TabamReconcileProgress::current()['cancelled'] ?? false) === true) {
                break;
            }

            $rows = TabamStagingRow::query()
                ->where('source_page', (string) $pageUrl)
                ->whereNull('source_url')
                ->orderBy('position')
                ->get();

            if ($rows->isEmpty()) {
                $cursor++;

                continue; // every staged card on this page is already resolved
            }

            try {
                $cards = $this->extractor->parseListing($this->guard->fetchHtml((string) $pageUrl), (string) $pageUrl);
            } catch (TabAmFetchException $e) {
                // Surface the EXACT reason; the cursor advances so one blocked page
                // never wedges the walk — a later start() retries it.
                $lastError = mb_substr('listing '.mb_substr((string) parse_url($pageUrl, PHP_URL_PATH), 0, 90).': '.$e->getMessage(), 0, 190);
                $cursor++;
                TabamReconcileProgress::patch(['pages_done' => $cursor, 'last_error' => $lastError]);

                continue;
            }

            foreach ($rows as $row) {
                $match = $this->matchCard($row, $cards);
                if ($match === 'ambiguous') {
                    $ambiguous++;
                } elseif ($match !== null) {
                    $row->forceFill(['source_url' => $match])->save();
                    $resolved++;
                }
            }

            $cursor++;
            TabamReconcileProgress::patch([
                'pages_done' => $cursor,
                'ambiguous' => $ambiguous,
                'last_error' => $lastError,
            ]);
        }

        // Listing slice exhausted → move to enrichment (or finish in runChunk).
        $sliceDone = $cursor >= $pages->count();
        if ($sliceDone) {
            TabamReconcileProgress::patch(['phase' => 'enrich', 'pages_done' => $cursor, 'enrich_cursor' => 0]);
        } else {
            TabamReconcileProgress::patch(['pages_done' => $cursor, 'ambiguous' => $ambiguous, 'last_error' => $lastError]);
        }

        return $resolved;
    }

    /**
     * Corroborated match for one staged row inside its listing page's cards.
     * Returns the detail URL, the literal 'ambiguous' marker (several corroborated
     * candidates — never guessed), or null when nothing qualifies.
     *
     * @param  list<array{url: string, title: string, tab_code: string|null, price_major: string|null}>  $cards
     */
    private function matchCard(TabamStagingRow $row, array $cards): ?string
    {
        if ($row->tab_code === null || $row->tab_code === '' || $cards === []) {
            return null; // without the code anchor the corroboration rule cannot hold
        }

        $index = max(0, (int) $row->position - 1);
        $candidates = [];

        foreach (range(max(0, $index - self::POSITION_WINDOW), min(count($cards) - 1, $index + self::POSITION_WINDOW)) as $j) {
            $card = $cards[$j];
            if (($card['tab_code'] ?? null) !== $row->tab_code) {
                continue; // TAB code is NECESSARY but never sufficient
            }

            // At least one independent corroborating signal:
            $signals = 0;
            if (abs($j - $index) <= 2) {
                $signals++; // stable listing position
            }
            if ($row->cost_minor !== null && $card['price_major'] !== null
                && (int) round((float) $card['price_major'] * 100) === (int) $row->cost_minor) {
                $signals++; // identical discounted price
            }
            if ($row->brand_name !== null && $row->brand_name !== ''
                && Str::contains(Str::upper($card['title']), Str::upper($row->brand_name))) {
                $signals++; // brand token present in the live card title
            }
            if ($row->sku !== null && $row->sku !== ''
                && Str::contains(Str::upper($card['title']), Str::upper($row->sku))) {
                $signals++; // manufacturer article present in the live card title
            }

            if ($signals >= 1) {
                $candidates[] = $card['url'];
            }
        }

        $unique = array_values(array_unique($candidates));
        if (count($unique) === 1) {
            return $unique[0];
        }
        if (count($unique) > 1) {
            return 'ambiguous';
        }

        // Live listings reorder constantly, so a staged row's recorded position is often
        // stale and the anchored window finds nothing. Widen to the whole page, but ask
        // for STRICTER evidence: the code has to be the card's own detail-path tail (the
        // tile caption can lose it to a rewrite) AND at least one independent identity
        // token has to agree. Still accepted only when unique on the page.
        $code = trim((string) $row->tab_code);
        if ($code === '') {
            return null;
        }
        $widened = [];
        foreach ($cards as $card) {
            if (! $this->cardCodeIs($card, $code) || ! $this->identityCorroborates($row, $card)) {
                continue;
            }
            $widened[] = $card['url'];
        }

        $unique = array_values(array_unique($widened));
        if (count($unique) === 1) {
            return $unique[0];
        }
        if (count($unique) > 1) {
            return 'ambiguous';
        }

        return null;
    }

    /**
     * Does the card's own detail path end with exactly this TAB code (…/ganzer-x-18182)?
     *
     * @param  array<string, mixed>  $card
     */
    private function cardCodeIs(array $card, string $code): bool
    {
        $tail = basename((string) (parse_url((string) ($card['url'] ?? ''), PHP_URL_PATH) ?? ''));

        return $tail !== ''
            && preg_match('/(?:^|-)'.preg_quote($code, '/').'$/u', $tail) === 1;
    }

    /**
     * Identity evidence independent of the TAB code: the manufacturer article or the
     * brand in the live tile, or an identical discounted price.
     *
     * @param  array<string, mixed>  $card
     */
    private function identityCorroborates(TabamStagingRow $row, array $card): bool
    {
        $haystack = Str::upper((string) ($card['title'] ?? ''));

        if ($row->sku !== null && $row->sku !== '' && str_contains($haystack, Str::upper((string) $row->sku))) {
            return true;
        }
        if ($row->brand_name !== null && $row->brand_name !== '' && str_contains($haystack, Str::upper((string) $row->brand_name))) {
            return true;
        }

        return $row->cost_minor !== null && $card['price_major'] !== null
            && (int) round((float) $card['price_major'] * 100) === (int) $row->cost_minor;
    }

    /**
     * Enrich the next bounded slice of URL-resolved rows from their real detail
     * pages. Failures record the exact reason and the id cursor advances. The pass
     * is exhausted once the cursor reaches the end of the id-ordered dataset.
     *
     * @return array{enriched: int, exhausted: bool}
     */
    private function enrichChunk(int $limit): array
    {
        $enriched = 0;
        $maxId = (int) TabamStagingRow::query()->max('id');
        $exhausted = false;

        while ($enriched < $limit) {
            $cursor = (int) (TabamReconcileProgress::current()['enrich_cursor'] ?? 0);
            if ($cursor >= $maxId) {
                $exhausted = true;
                break;
            }

            $row = TabamStagingRow::query()
                ->where('id', '>', $cursor)
                ->whereNotNull('source_url')
                ->whereNull('enriched_at')
                ->orderBy('id')
                ->first();

            if ($row === null) {
                $exhausted = true; // remainder of the id range holds no enrichable row
                break;
            }

            if ((TabamReconcileProgress::current()['cancelled'] ?? false) === true) {
                break;
            }

            $url = (string) $row->source_url;
            try {
                $detail = $this->extractor->parseDetail($this->guard->fetchHtml($url), $url);
                $row->forceFill(array_filter([
                    'image_url' => $row->image_url ?? ($detail['images'][0] ?? null),
                    'description_hy' => $row->description_hy === null && ($detail['description_hy'] ?? null) !== null
                        ? mb_substr((string) $detail['description_hy'], 0, 4000) : null,
                    'description_ru' => $row->description_ru === null && ($detail['description_ru'] ?? null) !== null
                        ? mb_substr((string) $detail['description_ru'], 0, 4000) : null,
                    'brand_name' => blank($row->brand_name) ? ($detail['brand'] ?? null) : null,
                    'enriched_at' => now(),
                ], static fn ($v) => $v !== null))
                    ->forceFill(['enrich_error' => null])
                    ->save();
                $enriched++;
            } catch (TabAmFetchException $e) {
                $st = TabamReconcileProgress::current();
                $row->forceFill(['enrich_error' => mb_substr($e->getMessage(), 0, 190)])->save();
                TabamReconcileProgress::patch([
                    'enrich_cursor' => (int) $row->id,
                    'enrich_failed' => (int) ($st['enrich_failed'] ?? 0) + 1,
                    'last_error' => mb_substr('detail '.mb_substr((string) parse_url($url, PHP_URL_PATH), 0, 90).': '.$e->getMessage(), 0, 190),
                ]);

                continue; // cursor advanced past the failure; chunk budget untouched
            }

            TabamReconcileProgress::patch(['enrich_cursor' => (int) $row->id]);
        }

        return ['enriched' => $enriched, 'exhausted' => $exhausted];
    }
}
