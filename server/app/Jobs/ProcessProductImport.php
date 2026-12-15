<?php

namespace App\Jobs;

use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Services\Catalog\ProductImporter;
use App\Support\CatalogCache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Batched product import processor (V3 §19).
 *
 * Runs on the Redis-backed `imports` queue (sync in tests). Loads the persisted
 * private upload only if the parsed rows are somehow absent, then applies pending
 * rows in bounded transactions of config('lumex.catalog.import_batch_size') so a
 * large file processes incrementally and a mid-run failure leaves completed rows
 * committed and retryable. Idempotent: only rows still marked pending are applied,
 * so re-dispatching after a retry never double-creates. Invalid rows are skipped
 * (their per-row errors are preserved for the importer UI).
 */
final class ProcessProductImport extends DomainJob
{
    public function __construct(private readonly int $importId)
    {
        // onQueue() rather than a typed $queue redeclaration — the Queueable
        // trait keeps the property untyped.
        $this->onQueue('imports');
    }

    public function handle(ProductImporter $importer, CatalogCache $cache): void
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
        $created = $import->created_rows;
        $updated = $import->updated_rows;
        $processed = $import->processed_rows;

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

            DB::transaction(function () use ($slice, $import, $actor, $importer, &$created, &$updated, &$processed): void {
                foreach ($slice as $row) {
                    try {
                        $outcome = $importer->applyRow($import, $row, $actor);
                        $created += $outcome === 'created' ? 1 : 0;
                        $updated += $outcome === 'updated' ? 1 : 0;
                    } catch (Throwable $e) {
                        $row->forceFill(['status' => 'invalid', 'errors' => [$e->getMessage()]])->save();
                    }
                    $processed++;
                }
            });
        }

        $import->forceFill([
            'status' => 'completed',
            'created_rows' => $created,
            'updated_rows' => $updated,
            'processed_rows' => $processed,
            'finished_at' => now(),
        ])->save();

        // Product state changed en masse — bust the public catalog caches (§24).
        $cache->flush();
    }
}
