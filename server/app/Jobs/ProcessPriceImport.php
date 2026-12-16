<?php

namespace App\Jobs;

use App\Models\PricingRevision;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Services\Pricing\PriceImporter;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Batched price import processor (Backend V5 §31).
 *
 * Runs on the Redis-backed `imports` queue (sync in tests). Applies pending rows in
 * bounded transactions so a large file processes incrementally and a mid-run failure
 * leaves completed rows committed and retryable. Idempotent: only rows still marked
 * pending are applied, so a retry never double-writes. A row that throws is captured
 * with its error message (the confidential price ledger stays debuggable without
 * re-uploading). Once anything landed, the global pricing revision is bumped so every
 * cached quote reports stale (§24).
 */
final class ProcessPriceImport extends DomainJob
{
    public function __construct(private readonly int $importId)
    {
        $this->onQueue('imports');
    }

    public function handle(PriceImporter $importer): void
    {
        $import = ProductImport::query()->find($this->importId);
        if ($import === null) {
            return;
        }

        /** @var User|null $actor */
        $actor = User::query()->find($import->initiated_by);
        if ($actor === null) {
            $import->forceFill(['status' => 'failed'])->save();

            return;
        }

        $import->forceFill(['status' => 'processing', 'started_at' => now()])->save();

        $batch = max(1, (int) config('lumex.catalog.import_batch_size', 200));
        $updated = $import->updated_rows;
        $processed = $import->processed_rows;
        $failed = $import->failed_rows;
        $changed = false;

        while (true) {
            $slice = ProductImportRow::query()
                ->where('product_import_id', $import->id)
                ->where('status', 'pending')
                ->orderBy('row_number')
                ->limit($batch)
                ->get();

            if ($slice->isEmpty()) {
                break;
            }

            DB::transaction(function () use ($slice, $import, $actor, $importer, &$updated, &$processed, &$failed, &$changed): void {
                foreach ($slice as $row) {
                    try {
                        $outcome = $importer->applyRow($import, $row, $actor);
                        if ($outcome === 'updated') {
                            $updated++;
                            $changed = true;
                        }
                    } catch (Throwable $e) {
                        $row->forceFill(['status' => 'invalid', 'errors' => [$e->getMessage()]])->save();
                        $failed++;
                    }
                    $processed++;
                }
            });
        }

        $import->forceFill([
            'status' => 'completed',
            'updated_rows' => $updated,
            'processed_rows' => $processed,
            'failed_rows' => $failed,
            'finished_at' => now(),
        ])->save();

        if ($changed) {
            PricingRevision::bump('global');
        }
    }
}
