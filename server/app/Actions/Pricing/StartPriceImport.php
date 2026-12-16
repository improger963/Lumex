<?php

namespace App\Actions\Pricing;

use App\Enums\AuditEvent;
use App\Events\PricingEvent;
use App\Jobs\ProcessPriceImport;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Services\Pricing\PriceImporter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Kick off a price import (Backend V5 §31).
 *
 * Mirrors the product/inventory import exactly: persist the upload to the PRIVATE
 * disk (never served), parse and map every row, then record a per-row validation
 * result WITHOUT touching any price. A dry run stops there and returns the preview;
 * a real run queues the batch processor so large files never block the request. The
 * import + rows are the durable history (§31 "import history"), and re-running is
 * safe because the processor only acts on pending rows.
 */
final class StartPriceImport
{
    public function __construct(private readonly PriceImporter $importer) {}

    /**
     * @param  array<string, string>|null  $columnMap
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
                'kind' => 'prices',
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
                $mapped = $this->importer->mapRow($raw, $columnMap);
                $sku = $mapped['fields']['sku'] ?? '';
                $key = $sku.'|'.($mapped['fields']['variantSku'] ?? '').'|'.($mapped['fields']['priceList'] ?? '').'|'.($mapped['fields']['tierMinQty'] ?? '');
                if (! isset($seenKeys[$key])) {
                    $seenKeys[$key] = $number;
                }
                $errors = $this->importer->validate($mapped, $mode, $number, $seenKeys);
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
        event(new PricingEvent(
            audit: AuditEvent::PriceImported,
            broadcastType: 'price_import.queued',
            entityIds: [(string) $import->id],
            actor: $actor,
            targetType: 'price_import',
            targetId: (string) $import->id,
            auditMeta: ['mode' => $mode, 'rows' => $import->total_rows, 'dryRun' => $dryRun],
            adminOnly: true,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));

        if (! $dryRun) {
            ProcessPriceImport::dispatch((int) $import->id);
        }

        return $import->loadCount('rows');
    }
}
