<?php

namespace App\Jobs;

use App\Models\ProductImport;
use App\Services\Import\TabAmStagingService;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Resumable staging walk for one group of ten (private TAB.am dataset).
 *
 * Runs on the `imports` queue like every other import job. A worker claims the
 * run with an atomic status transition, so two overlapping workers can never
 * walk the same import; a crashed claim is released back to `queued` for the
 * operator-visible retry verb. The walk itself is idempotent (persisted
 * identities + stable cursor), so a queue retry mid-group resumes cleanly and
 * never duplicates a preview row. No catalog write ever happens here.
 */
final class ProcessTabAmStagingBatch extends DomainJob
{
    public int $timeout = 120; // the walk is CPU/DB bound (no network), but covers a full group sweep

    public function __construct(private readonly int $importId)
    {
        $this->onQueue('imports');
    }

    public function handle(TabAmStagingService $staging): void
    {
        // Atomic claim: only a queued run may enter. This is the no-overlapping-
        // workers guarantee the review process depends on.
        $claimed = ProductImport::query()
            ->where('id', $this->importId)
            ->where('status', 'queued')
            ->update(['status' => 'processing', 'started_at' => now()]);
        if ($claimed !== 1) {
            return;
        }

        $import = ProductImport::query()->find($this->importId);
        if ($import === null || $import->source_kind !== 'tabam' || (((array) $import->source_state)['pipeline'] ?? '') !== 'staging') {
            return;
        }

        try {
            $result = $staging->runNextGroup($import);
        } catch (Throwable $e) {
            // Release the claim as a visible failure; partial rows/cursor stay put.
            DB::transaction(function () use ($import, $e): void {
                $state = (array) $import->fresh()->source_state;
                $state['last_error'] = $e->getMessage();
                $import->fresh()->forceFill(['status' => 'failed', 'source_state' => $state])->save();
            });

            throw $e;
        }

        $import->forceFill([
            'processed_rows' => (int) $import->rows()->whereNotNull('review_state')->count(),
            'summary' => array_merge((array) $import->summary, ['last_group' => $result]),
        ])->save();
    }
}
