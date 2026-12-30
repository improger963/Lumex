<?php

namespace App\Jobs;

use App\Exceptions\TabAmFetchException;
use App\Models\ProductImport;
use App\Models\User;
use App\Services\Import\TabAmIngestService;
use Throwable;

/**
 * Bounded TAB.am category scan (source ingestion).
 *
 * Runs on the Redis-backed `imports` queue like the file import — the request
 * that started it never fetches anything synchronously. It resumes from the
 * import's stored cursor, collects up to one batch of eligible new SKUs, then
 * parks the import in `awaiting_approval` with an immutable per-row preview and
 * honest counts (eligible / skipped-match / held-for-review). A security refusal
 * (allowlist / private IP / robots) fails the job loudly with a visible reason;
 * it is never retried into a bypass. Re-running is safe: the cursor and the
 * tabam_seen ledger make successive runs idempotent.
 */
final class FetchTabAmCategory extends DomainJob
{
    public function __construct(private readonly int $importId)
    {
        $this->onQueue('imports');
    }

    public function handle(TabAmIngestService $ingest): void
    {
        $import = ProductImport::query()->find($this->importId);
        if ($import === null || $import->source_kind !== 'tabam') {
            return;
        }

        /** @var User|null $actor */
        $actor = User::query()->find($import->initiated_by);
        if ($actor === null) {
            $import->forceFill(['status' => 'failed', 'summary' => ['reason' => 'initiator_missing']])->save();

            return;
        }

        $import->forceFill(['status' => 'processing', 'started_at' => $import->started_at ?? now()])->save();

        $mode = (string) (((array) $import->source_state)['mode'] ?? 'category');
        if ($mode === 'all' || (((array) $import->source_state)['pipeline'] ?? '') === 'staging') {
            return; // staging runs are walked exclusively by ProcessTabAmStagingBatch
        }

        try {
            if ($mode === 'discover') {
                $discovery = $ingest->discover($import);
                $import->forceFill([
                    'status' => 'completed',
                    'finished_at' => now(),
                    'summary' => [
                        'discovered_sections' => count($discovery['sections']),
                        'listing_pages' => $discovery['pages'],
                        'cards_seen' => $discovery['cards'],
                        'stop_reason' => $discovery['stop_reason'],
                    ],
                ])->save();

                return;
            }

            $result = $mode === 'single' ? $ingest->runSingle($import) : $ingest->run($import);
        } catch (TabAmFetchException $e) {
            // unsafe / robots are authoritative refusals — do not retry into a bypass.
            $import->forceFill([
                'status' => 'failed',
                'summary' => ['reason' => $e->getMessage(), 'kind' => $e->kind()],
            ])->save();

            if ($e->kind() === 'unexpected') {
                throw $e; // let the queue retry policy handle a transient structure error
            }

            return;
        } catch (Throwable $e) {
            $import->forceFill(['status' => 'failed', 'summary' => ['reason' => $e->getMessage()]])->save();

            throw $e;
        }

        $import->forceFill([
            'status' => 'awaiting_approval',
            'finished_at' => now(),
            'summary' => [
                'eligible' => $result['eligible'],
                'skipped_match' => $result['skipped'],
                'held_for_review' => $result['held'],
                'pages' => $result['pages'],
                'exhausted' => $result['exhausted'],
                'stop_reason' => $result['stop_reason'],
                'has_more' => ! $result['exhausted'] || $result['stop_reason'] !== null,
            ],
        ])->save();
    }
}
