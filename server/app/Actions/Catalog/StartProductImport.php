<?php

namespace App\Actions\Catalog;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Jobs\ProcessProductImport;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Services\Catalog\ProductImporter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Kick off a product import (V3 §19).
 *
 * Persists the upload to the PRIVATE disk (never served), parses and maps every
 * row, then records a per-row validation result without touching products. A dry
 * run stops there and returns the preview; a real run queues the batch processor
 * (Redis) so large files never block the request. The import + rows are the durable
 * history; re-running is safe because the processor only acts on pending rows.
 */
final class StartProductImport
{
    public function __construct(private readonly ProductImporter $importer) {}

    /**
     * @param  array<string, mixed>  $input  validated ImportProductsRequest payload
     */
    public function handle(User $actor, UploadedFile $file, string $format, string $mode, ?array $columnMap, bool $dryRun): ProductImport
    {
        $ext = Str::lower((string) $file->getClientOriginalExtension()) ?: ($format === 'json' ? 'json' : 'csv');
        $stored = 'imports/'.(string) Str::uuid().'.'.$ext;
        DB::transaction(function () use (&$import, $actor, $file, $format, $mode, $columnMap, $dryRun, $stored): void {
            Storage::disk('private')->put($stored, file_get_contents($file->getRealPath()));

            $rows = $this->importer->readRows($file, $format);

            $import = ProductImport::query()->create([
                'filename' => $file->getClientOriginalName(),
                'format' => $format,
                'mode' => $mode,
                'status' => $dryRun ? 'preview' : 'queued',
                'total_rows' => count($rows),
                'column_map' => $columnMap,
                'disk' => 'private',
                'stored_path' => $stored,
                'initiated_by' => $actor->id,
            ]);

            $seenSkus = [];
            $invalid = 0;
            $number = 0;
            foreach ($rows as $raw) {
                $number++;
                $mapped = $this->importer->mapRow($raw, $columnMap);
                $sku = $mapped['fields']['sku'] ?? '';
                if ($sku !== '' && ! isset($seenSkus[$sku])) {
                    $seenSkus[$sku] = $number;
                }
                $errors = $this->importer->validate($mapped, $mode, $number, $seenSkus);
                $status = $errors === [] ? 'pending' : 'invalid';
                $invalid += $errors === [] ? 0 : 1;

                ProductImportRow::query()->create([
                    'product_import_id' => $import->id,
                    'row_number' => $number,
                    'sku' => $sku !== '' ? $sku : null,
                    'payload' => $mapped,
                    'status' => $status,
                    'errors' => $errors ?: null,
                ]);
            }

            $import->forceFill([
                'failed_rows' => $invalid,
                'summary' => ['invalid' => $invalid, 'dryRun' => $dryRun],
            ])->save();
        });

        /** @var ProductImport $import */
        event(new CatalogEvent(
            audit: AuditEvent::ProductImported,
            broadcastType: 'import.queued',
            entityIds: [(string) $import->id],
            actor: $actor,
            targetType: 'product_import',
            targetId: (string) $import->id,
            auditMeta: ['mode' => $mode, 'rows' => $import->total_rows, 'dryRun' => $dryRun],
            adminOnly: true,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));

        if (! $dryRun) {
            ProcessProductImport::dispatch((int) $import->id);
        }

        return $import->loadCount('rows');
    }
}
