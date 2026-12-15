<?php

namespace App\Jobs;

use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Services\Inventory\InventoryImporter;
use App\Support\CatalogCache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Batched inventory (opening-balance) import processor (V4 §27).
 *
 * Runs on the Redis-backed `imports` queue (sync in tests), mirroring
 * ProcessProductImport. Applies pending rows in bounded transactions of
 * config('lumex.inventory.import_batch_size') so a large file posts
 * incrementally and a mid-run failure leaves completed rows committed and
 * retryable. Idempotent twice over: only rows still marked pending are touched,
 * and each engine posting carries a per-row idempotency key, so a retried batch
 * can never double-open a balance. Invalid rows are skipped with their errors
 * preserved. Balances move ONLY through the engine — never a direct write — and
 * the derived read caches are dropped after the run so availability reflects the
 * newly imported stock (§25).
 */
final class ProcessInventoryImport extends DomainJob
{
    public function __construct(private readonly int $importId)
    {
        // onQueue() rather than a typed $queue redeclaration — the Queueable
        // trait keeps the property untyped.
        $this->onQueue('imports');
    }

    public function handle(InventoryImporter $importer, CatalogCache $cache): void
    {
        $import = ProductImport::query()->where('kind', 'inventory')->find($this->importId);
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

        $batch = max(1, (int) config('lumex.inventory.import_batch_size', 200));
        $opened = $import->created_rows;
        $processed = $import->processed_rows;
        $productIds = [];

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

            DB::transaction(function () use ($slice, $import, $actor, $importer, &$opened, &$processed, &$productIds): void {
                foreach ($slice as $row) {
                    try {
                        $outcome = $importer->applyRow($import, $row, $actor);
                        $productIds[$outcome['product_id']] = true;
                        $opened += $outcome['replayed'] ? 0 : 1;
                    } catch (Throwable $e) {
                        $row->forceFill(['status' => 'invalid', 'errors' => [$e->getMessage()]])->save();
                    }
                    $processed++;
                }
            });
        }

        $import->forceFill([
            'status' => 'completed',
            'created_rows' => $opened,
            'processed_rows' => $processed,
            'finished_at' => now(),
        ])->save();

        // New stock landed: drop every derived inventory read cache and the
        // public availability projections so the storefront reflects it (§25).
        if ($productIds !== []) {
            $cache->forgetFamily('availability');
            $cache->forgetFamily('lowstock');
            $cache->forgetFamily('product');
            $cache->forgetFamily('filters');
        }
    }
}
