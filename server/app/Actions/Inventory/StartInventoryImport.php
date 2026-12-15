<?php

namespace App\Actions\Inventory;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Exceptions\ApiException;
use App\Jobs\ProcessInventoryImport;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryImporter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Kick off an inventory (opening-balance) import (V4 §27).
 *
 * Mirrors StartProductImport exactly — private-disk upload, per-row parse +
 * validation persisted up front, dry-run stops at a preview — but tags the job
 * `kind = inventory`, binds a default warehouse and validates that warehouse up
 * front. No stock moves here: posting only happens in the batched processor, and
 * even then exclusively through the movement engine. The import + rows are the
 * durable history; re-running is safe because the processor only acts on rows
 * still marked pending.
 */
final class StartInventoryImport
{
    public function __construct(private readonly InventoryImporter $importer) {}

    /**
     * @param  array<string, string>|null  $columnMap
     */
    public function handle(User $actor, UploadedFile $file, string $format, ?int $warehouseId, ?array $columnMap, bool $dryRun): ProductImport
    {
        // A single default warehouse is mandatory unless every row names one; when
        // supplied it must be an active warehouse (§27 mapping rules).
        if ($warehouseId !== null && ! Warehouse::query()->active()->where('id', $warehouseId)->exists()) {
            throw new ApiException(422, 'WAREHOUSE_NOT_FOUND', __('inventory.errors.WAREHOUSE_NOT_FOUND'));
        }

        $maxRows = (int) config('lumex.inventory.import_max_rows', 20_000);
        $ext = Str::lower((string) $file->getClientOriginalExtension()) ?: ($format === 'json' ? 'json' : 'csv');
        $stored = 'imports/'.(string) Str::uuid().'.'.$ext;

        DB::transaction(function () use (&$import, $actor, $file, $format, $warehouseId, $columnMap, $dryRun, $stored, $maxRows): void {
            Storage::disk('private')->put($stored, file_get_contents($file->getRealPath()));

            $rows = $this->importer->readRows($file, $format);
            if (count($rows) > $maxRows) {
                throw new ApiException(422, 'IMPORT_TOO_LARGE', __('inventory.errors.IMPORT_TOO_LARGE', ['max' => $maxRows]));
            }

            $import = ProductImport::query()->create([
                'filename' => $file->getClientOriginalName(),
                'format' => $format,
                'mode' => 'upsert',
                'kind' => 'inventory',
                'warehouse_id' => $warehouseId,
                'status' => $dryRun ? 'preview' : 'queued',
                'total_rows' => count($rows),
                'column_map' => $columnMap,
                'disk' => 'private',
                'stored_path' => $stored,
                'initiated_by' => $actor->id,
            ]);

            $seenKeys = [];
            $invalid = 0;
            $number = 0;
            foreach ($rows as $raw) {
                $number++;
                $fields = $this->importer->mapRow($raw, $columnMap);
                $key = $this->importer->rowKey($fields, $warehouseId);
                if ($key !== '@' && ! isset($seenKeys[$key])) {
                    $seenKeys[$key] = $number;
                }
                $errors = $this->importer->validate($fields, $number, $seenKeys, $actor, $warehouseId);
                $status = $errors === [] ? 'pending' : 'invalid';
                $invalid += $errors === [] ? 0 : 1;

                ProductImportRow::query()->create([
                    'product_import_id' => $import->id,
                    'row_number' => $number,
                    'sku' => (string) ($fields['variant_sku'] ?? $fields['sku'] ?? '') ?: null,
                    'payload' => ['fields' => $fields],
                    'status' => $status,
                    'errors' => $errors ?: null,
                ]);
            }

            $import->forceFill([
                'failed_rows' => $invalid,
                'summary' => ['invalid' => $invalid, 'dryRun' => $dryRun, 'kind' => 'inventory'],
            ])->save();
        });

        /** @var ProductImport $import */
        event(new CatalogEvent(
            audit: AuditEvent::InventoryImported,
            broadcastType: 'inventory.import.queued',
            entityIds: [(string) $import->id],
            actor: $actor,
            targetType: 'inventory_import',
            targetId: (string) $import->id,
            hint: ['warehouse_id' => $warehouseId !== null ? (string) $warehouseId : null],
            auditMeta: ['rows' => $import->total_rows, 'warehouse_id' => $warehouseId, 'dryRun' => $dryRun],
            adminOnly: true,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));

        if (! $dryRun) {
            ProcessInventoryImport::dispatch((int) $import->id);
        }

        return $import->loadCount('rows');
    }
}
