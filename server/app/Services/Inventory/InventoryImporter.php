<?php

namespace App\Services\Inventory;

use App\Enums\MovementType;
use App\Exceptions\ApiException;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\User;
use App\Models\Warehouse;
use App\Support\MoneyParser;
use App\Support\Qty;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;

/**
 * Server-side inventory import engine (V4 §27).
 *
 * Reuses the V3 import architecture wholesale — the same durable
 * product_imports / product_import_rows tables, the same private-disk upload
 * and batched queue processor — differentiated only by `kind = inventory`.
 * Its job is to turn CSV/JSON rows into OPENING BALANCES, and it does so
 * exclusively through the authoritative movement engine: the import layer
 * NEVER writes an inventory_balances row directly (§27). Existing product and
 * variant SKUs are matched (variant SKU wins over product SKU, §04); quantities
 * must be positive whole units for indivisible stock; opening costs attach ONLY
 * when a verified figure is supplied by an actor entitled to costs — a missing
 * cost is left explicitly unverified (NULL), never invented. Row-level errors
 * (unknown SKU, bad quantity, unresolvable warehouse, in-file duplicates) are
 * preserved per row so a failed line is debuggable without re-uploading, and the
 * processor is idempotent: each posting carries a per-row idempotency key so a
 * retried batch can never double-post an opening movement.
 */
final class InventoryImporter
{
    /** Canonical target field => acceptable source column aliases (snake/camel/localised). */
    private const ALIASES = [
        'sku' => ['sku', 'product_sku', 'productsku', 'article', 'itemcode', 'apranqi_kod', 'code'],
        'variant_sku' => ['variant_sku', 'variantsku', 'var_sku', 'sku_variant', 'variantcode'],
        'qty' => ['qty', 'quantity', 'on_hand', 'onhand', 'stock', 'opening_qty', 'openingqty', 'initial', 'count'],
        'unit_cost' => ['unit_cost', 'unitcost', 'cost', 'cost_price', 'costprice', 'opening_cost', 'rekds_gyn'],
        'warehouse' => ['warehouse', 'warehouse_code', 'warehousecode', 'warehouse_id', 'wh', 'location', 'depo'],
    ];

    public function __construct(
        private readonly SellableItems $sellables,
        private readonly InventoryEngine $engine,
    ) {}

    /**
     * Read the uploaded file into a list of raw associative rows (CSV/JSON).
     *
     * @return list<array<string, mixed>>
     */
    public function readRows(UploadedFile $file, string $format): array
    {
        $contents = (string) file_get_contents($file->getRealPath());

        if ($format === 'json') {
            $decoded = json_decode($contents, true);
            if (! is_array($decoded)) {
                throw new ApiException(422, 'BAD_REQUEST', __('catalog.errors.UNSUPPORTED_FORMAT'));
            }
            $list = isset($decoded['items']) && is_array($decoded['items']) ? $decoded['items'] : $decoded;

            return array_values(array_filter($list, 'is_array'));
        }

        return $this->parseCsv($contents);
    }

    /**
     * @return list<array<string, string>>
     */
    private function parseCsv(string $contents): array
    {
        $lines = preg_split('/\R/u', trim($contents)) ?: [];
        $rows = [];
        $header = null;
        foreach ($lines as $line) {
            if ($line === '') {
                continue;
            }
            $cells = str_getcsv($line, ',', '"', '\\');
            if ($header === null) {
                $header = array_map(static fn ($c) => trim((string) $c), $cells);

                continue;
            }
            $assoc = [];
            foreach ($header as $i => $col) {
                $assoc[$col] = isset($cells[$i]) ? trim((string) $cells[$i]) : '';
            }
            $rows[] = $assoc;
        }

        return $rows;
    }

    /**
     * Normalise a raw row into canonical inventory columns, honouring an
     * explicit column map when supplied, else alias auto-detection.
     *
     * @param  array<string, mixed>  $raw
     * @param  array<string, string>|null  $columnMap  source column => canonical field
     * @return array<string, string>
     */
    public function mapRow(array $raw, ?array $columnMap): array
    {
        $fields = [];
        foreach ($raw as $column => $value) {
            $value = is_scalar($value) ? trim((string) $value) : '';
            $normalizedCol = Str::lower(preg_replace('/[\s\-]+/u', '_', (string) $column) ?? (string) $column);

            $canonical = $columnMap[$column] ?? $columnMap[$normalizedCol] ?? null;
            $canonical ??= $this->detect($normalizedCol);

            if ($canonical !== null && $value !== '') {
                $fields[$canonical] = $value;
            }
        }

        return $fields;
    }

    private function detect(string $normalizedCol): ?string
    {
        $needle = Str::lower(str_replace('_', '', $normalizedCol));
        foreach (self::ALIASES as $canonical => $aliases) {
            foreach ($aliases as $alias) {
                if (str_replace('_', '', $alias) === $needle) {
                    return $canonical;
                }
            }
        }

        return null;
    }

    /** The file-level duplicate key for a mapped row (sellable @ warehouse). */
    public function rowKey(array $fields, ?int $defaultWarehouseId): string
    {
        $sku = (string) ($fields['variant_sku'] ?? $fields['sku'] ?? '');
        $wh = (string) ($fields['warehouse'] ?? $defaultWarehouseId ?? '');

        return $sku.'@'.$wh;
    }

    /**
     * Validate one mapped row for preview/apply. Returns human-readable messages;
     * empty means the row is appliable. Sellable and warehouse resolution are
     * verified here so a broken reference surfaces at preview time, not mid-run.
     *
     * @param  array<string, string>  $fields
     * @param  array<string, int>  $seenKeys  rowKey => first row number seen
     * @return list<string>
     */
    public function validate(array $fields, int $rowNumber, array $seenKeys, User $actor, ?int $defaultWarehouseId): array
    {
        $errors = [];

        $sku = trim((string) ($fields['variant_sku'] ?? $fields['sku'] ?? ''));
        if ($sku === '') {
            $errors[] = __('inventory.errors.IMPORT_SKU_REQUIRED');
        } else {
            try {
                $sellable = $this->sellables->resolveBySku($sku);
            } catch (ApiException) {
                $errors[] = __('inventory.errors.IMPORT_SELLABLE_NOT_FOUND', ['sku' => $sku]);
                $sellable = null;
            }
        }

        // Duplicate detection: same sellable @ warehouse appearing twice in-file.
        $key = $this->rowKey($fields, $defaultWarehouseId);
        if ($sku !== '' && isset($seenKeys[$key]) && $seenKeys[$key] !== $rowNumber) {
            $errors[] = __('inventory.errors.IMPORT_DUPLICATE_ROW', ['row' => $seenKeys[$key]]);
        }

        // Quantity: required, numeric, strictly positive (an opening balance is inbound).
        $qtyRaw = (string) ($fields['qty'] ?? '');
        if ($qtyRaw === '' || ! is_numeric($qtyRaw)) {
            $errors[] = __('inventory.errors.IMPORT_QTY_REQUIRED');
        } elseif (isset($sellable) && Qty::lte($qtyRaw, '0')) {
            $errors[] = __('inventory.errors.ZERO_QUANTITY');
        } elseif (isset($sellable) && $this->sellables->isIndivisible($sellable['unit']) && ! Qty::isInteger($qtyRaw)) {
            $errors[] = __('inventory.errors.FRACTIONAL_NOT_ALLOWED');
        }

        // Cost: shape-check only. It attaches at apply time IF the actor is
        // entitled; a costed row by a non-entitled actor is still valid to import,
        // the cost is simply dropped (never invented, never leaked).
        $costRaw = (string) ($fields['unit_cost'] ?? '');
        if ($costRaw !== '' && (! is_numeric($costRaw) || Qty::isNegative($costRaw))) {
            $errors[] = __('inventory.errors.INVALID_UNIT_COST');
        }
        if ($costRaw !== '' && ! $actor->canPermission('products.costPrice')) {
            $errors[] = __('inventory.errors.COST_FORBIDDEN');
        }

        // Warehouse: per-row code/id when present, else the import default.
        if ($this->resolveWarehouseRef($fields['warehouse'] ?? null, $defaultWarehouseId) === null) {
            $errors[] = __('inventory.errors.IMPORT_WAREHOUSE_NOT_FOUND');
        }

        return $errors;
    }

    /**
     * Resolve the target warehouse for a row: an explicit code/id beats the
     * import-level default. Null means unresolvable (a validation error).
     *
     * @return ?array{id: int}
     */
    private function resolveWarehouseRef(?string $needle, ?int $defaultId): ?array
    {
        $needle = $needle !== null ? trim($needle) : '';

        if ($needle !== '') {
            $wh = ctype_digit($needle)
                ? Warehouse::query()->where('id', (int) $needle)->first()
                : Warehouse::query()->where('code', Str::upper($needle))->first();
            if ($wh === null) {
                return null;
            }

            return ['id' => (int) $wh->id];
        }

        if ($defaultId !== null) {
            $wh = Warehouse::query()->find($defaultId);

            return $wh !== null ? ['id' => (int) $wh->id] : null;
        }

        return null;
    }

    /**
     * Apply one validated row: post an Opening movement through the engine
     * (the ONLY balance-mutating path, §27). Must run inside the caller's
     * transaction. Returns the affected product id and whether it was a replay.
     *
     * @return array{product_id: int, warehouse_id: int, replayed: bool}
     */
    public function applyRow(ProductImport $import, ProductImportRow $row, User $actor): array
    {
        /** @var array<string, string> $fields */
        $fields = $row->payload['fields'] ?? [];

        $sku = trim((string) ($fields['variant_sku'] ?? $fields['sku'] ?? ''));
        $sellable = $this->sellables->resolveBySku($sku);

        $warehouseRef = $this->resolveWarehouseRef($fields['warehouse'] ?? null, $import->warehouse_id);
        if ($warehouseRef === null) {
            throw new ApiException(422, 'IMPORT_WAREHOUSE_NOT_FOUND', __('inventory.errors.IMPORT_WAREHOUSE_NOT_FOUND'));
        }
        /** @var Warehouse $warehouse */
        $warehouse = Warehouse::query()->active()->findOrFail($warehouseRef['id']);

        $qty = Qty::of((string) $fields['qty']);
        if (! Qty::isPositive($qty)) {
            throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
        }

        // Cost attaches only when supplied AND the initiator is entitled (§27):
        // an unverified opening cost stays NULL — never derived, never invented.
        $costRaw = trim((string) ($fields['unit_cost'] ?? ''));
        $unitCost = $costRaw !== '' && $actor->canPermission('products.costPrice')
            ? MoneyParser::toMinor($costRaw)
            : null;

        $result = $this->engine->apply($sellable, $warehouse, MovementType::Opening, $qty, [
            'reference_type' => 'inventory_import',
            'reference_id' => $import->id,
            'reference_number' => $import->filename,
            'reason' => 'opening',
            'unit_cost_minor' => $unitCost,
            'currency' => 'AMD',
            'idempotency_key' => "inv-import:{$import->id}:row:{$row->row_number}",
            'actor' => $actor,
        ]);

        $row->forceFill([
            'product_id' => $sellable['product']->id,
            'variant_id' => $sellable['variant']?->id,
            'status' => $result['replayed'] ? 'skipped' : 'created',
        ])->save();

        return [
            'product_id' => (int) $sellable['product']->id,
            'warehouse_id' => (int) $warehouse->id,
            'replayed' => (bool) $result['replayed'],
        ];
    }
}
