<?php

namespace App\Services\Pricing;

use App\Actions\Pricing\RecordBasePrice;
use App\Actions\Pricing\UpsertVolumeTier;
use App\Enums\PriceHistorySource;
use App\Enums\PriceListType;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceHistory;
use App\Models\PriceList;
use App\Models\PriceListItem;
use App\Models\Product;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\VolumePriceTier;
use App\Support\MoneyParser;
use App\Support\Qty;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Throwable;

/**
 * The server-side price import engine (Backend V5 §31).
 *
 * Reuses the V3/V4 durable import architecture — a private-disk upload, per-row
 * normalized payload, dry-run preview and a batched queue processor — under the
 * `prices` kind. Rows address sellables ONLY through durable SKU / variant-SKU
 * identifiers, never DB ids, and are matched against the catalog so an unknown
 * SKU fails with a row error instead of creating a fictional price (§31). Money
 * goes through the single MoneyParser boundary into integer AMD minor units; the
 * actual writes are delegated to the authoritative writers (RecordBasePrice for
 * the base price, the same list-item + history journal bulk uses, UpsertVolumeTier
 * for ladders) so an import is indistinguishable from a careful manual edit in the
 * ledger. Nothing is written during validation, so an invalid file is always safe
 * to preview, and `create` mode never clobbers a price a human already set.
 */
final class PriceImporter
{
    /** Canonical target field => acceptable source column aliases (snake/camel/romanised). */
    private const ALIASES = [
        'sku' => ['sku', 'article', 'articlenumber', 'itemcode', 'apranqi_kod'],
        'variantSku' => ['variantsku', 'variant_sku', 'variant', 'skusuffix', 'sku_suffix'],
        'priceList' => ['pricelist', 'price_list', 'list', 'listcode', 'price_list_code'],
        'sellingPrice' => ['price', 'sellingprice', 'selling_price', 'selling', 'base_price', 'gyn'],
        'wholesalePrice' => ['wholesaleprice', 'wholesale_price', 'wholesale', 'matarqayin_gyn'],
        'vipPrice' => ['vipp', 'vipprice', 'vip_price', 'vip'],
        'effectiveFrom' => ['effectivefrom', 'effective_from', 'valid_from', 'start', 'starts', 'from'],
        'effectiveTo' => ['effectiveto', 'effective_to', 'valid_to', 'end', 'ends', 'to'],
        'tierMinQty' => ['tierminqty', 'tier_min_qty', 'minqty', 'min_qty'],
        'tierMaxQty' => ['tiermaxqty', 'tier_max_qty', 'maxqty', 'max_qty'],
        'tierPercent' => ['tierpercent', 'tier_percent', 'percent', 'discountpercent'],
        'tierPrice' => ['tierprice', 'tier_price', 'tierunitprice', 'tier_unit_price'],
    ];

    /** @var list<string> price columns that must parse to a positive minor amount when present */
    private const PRICE_FIELDS = ['sellingPrice', 'wholesalePrice', 'vipPrice', 'tierPrice'];

    public function __construct(
        private readonly RecordBasePrice $basePrice,
        private readonly UpsertVolumeTier $upsertTier,
    ) {}

    /**
     * Read the uploaded file into a list of raw associative rows.
     *
     * @return list<array<string, string>>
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
     * Normalise a raw row into canonical keys using an explicit column map when
     * supplied, else alias auto-detection.
     *
     * @param  array<string, string>  $raw
     * @param  array<string, string>|null  $columnMap  source column => canonical field
     * @return array{fields: array<string, string>}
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

        return ['fields' => $fields];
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

    /**
     * Validate a mapped row for the given mode. Returns a list of human messages;
     * empty means the row is appliable. No writes happen here (§31: previews are
     * always safe), but every failure the engine would hit is surfaced early.
     *
     * @param  array{fields: array<string, string>}  $mapped
     * @param  array<string, int>  $fileKeys  dedupe key => first row number seen
     * @return list<string>
     */
    public function validate(array $mapped, string $mode, int $rowNumber, array $fileKeys): array
    {
        $errors = [];
        $f = $mapped['fields'];
        $sku = $f['sku'] ?? '';

        if ($sku === '') {
            return [__('pricing.errors.SKU_MISSING')];
        }

        $key = $this->dedupeKey($f);
        if (isset($fileKeys[$key]) && $fileKeys[$key] !== $rowNumber) {
            $errors[] = __('pricing.errors.DUPLICATE_SELLABLE');
        }

        $product = Product::query()->where('sku', $sku)->first();
        if ($product === null) {
            // §31: never create a fictional price — the identifier must exist.
            $errors[] = __('pricing.errors.SELLABLE_NOT_FOUND');

            return $errors;
        }

        if (($f['variantSku'] ?? '') !== '') {
            $variant = ProductVariant::query()
                ->where('sku', $f['variantSku'])
                ->where('product_id', $product->id)
                ->exists();
            if (! $variant) {
                $errors[] = __('pricing.errors.SELLABLE_NOT_FOUND');
            }
        }

        $hasAny = false;
        foreach (['sellingPrice', 'wholesalePrice', 'vipPrice', 'tierMinQty'] as $flag) {
            $hasAny = $hasAny || ($f[$flag] ?? '') !== '';
        }
        if (! $hasAny) {
            $errors[] = __('pricing.errors.NO_PRICE');
        }

        foreach (self::PRICE_FIELDS as $field) {
            if (($f[$field] ?? '') !== '' && ! $this->isPositiveMinor($f[$field])) {
                $errors[] = __('pricing.errors.PRICE_INVALID');
            }
        }

        if (($f['tierMinQty'] ?? '') !== '') {
            $errors = array_merge($errors, $this->validateTier($f));
        }

        if (($f['priceList'] ?? '') !== '' && ($f['sellingPrice'] ?? '') !== '') {
            if ($this->resolveList($f['priceList'], null) === null) {
                $errors[] = __('pricing.errors.LIST_NOT_AVAILABLE');
            }
        }

        return $errors;
    }

    /**
     * @param  array<string, string>  $f
     * @return list<string>
     */
    private function validateTier(array $f): array
    {
        $errors = [];

        $min = Qty::of($f['tierMinQty']);
        if (! Qty::isPositive($min) || ! Qty::isInteger($min)) {
            $errors[] = __('pricing.errors.QTY_INVALID');
        }
        if (($f['tierMaxQty'] ?? '') !== '') {
            $max = Qty::of($f['tierMaxQty']);
            if (Qty::cmp($max, $min) <= 0) {
                $errors[] = __('pricing.errors.QTY_RANGE_INVALID');
            }
        }

        $hasPercent = ($f['tierPercent'] ?? '') !== '';
        $hasFixed = ($f['tierPrice'] ?? '') !== '';

        if ($hasPercent === $hasFixed) {
            // Exactly one benefit: a percent reduction XOR a fixed unit price (§11).
            $errors[] = __('pricing.errors.BENEFIT_EXCLUSIVE');
        } elseif ($hasPercent) {
            $percent = (int) $f['tierPercent'];
            if ($percent < 1 || $percent > 99) {
                $errors[] = __('pricing.errors.PERCENT_INVALID');
            }
        }

        return $errors;
    }

    private function isPositiveMinor(string $major): bool
    {
        if (! is_numeric($major)) {
            return false;
        }
        try {
            $minor = MoneyParser::toMinor($major);
        } catch (Throwable) {
            return false;
        }

        return $minor !== null && $minor > 0;
    }

    /**
     * Apply one validated row. Returns applied|skipped. Errors throw so the batch
     * processor can capture them per-row without aborting the file.
     */
    public function applyRow(ProductImport $import, ProductImportRow $row, User $actor): string
    {
        $f = $row->payload['fields'] ?? [];
        $mode = $import->mode;

        $product = Product::query()->where('sku', (string) ($f['sku'] ?? ''))->first();
        if ($product === null) {
            $row->forceFill(['status' => 'invalid', 'errors' => [__('pricing.errors.SELLABLE_NOT_FOUND')]])->save();

            return 'skipped';
        }

        $type = InventoryBalance::SELLABLE_PRODUCT;
        $id = (int) $product->id;
        $variantId = null;

        if (($f['variantSku'] ?? '') !== '') {
            $variant = ProductVariant::query()->where('sku', $f['variantSku'])->where('product_id', $product->id)->first();
            if ($variant === null) {
                $row->forceFill(['status' => 'invalid', 'errors' => [__('pricing.errors.SELLABLE_NOT_FOUND')]])->save();

                return 'skipped';
            }
            $type = InventoryBalance::SELLABLE_VARIANT;
            $id = (int) $variant->id;
            $variantId = (int) $variant->id;
        }

        $applied = false;
        $from = $this->dateOrNull($f['effectiveFrom'] ?? null);
        $to = $this->dateOrNull($f['effectiveTo'] ?? null);
        $listCode = ($f['priceList'] ?? '') !== '' ? $f['priceList'] : null;

        // Selling price: a base price when no list is named, a list item otherwise.
        if (($f['sellingPrice'] ?? '') !== '') {
            $minor = MoneyParser::toMinor($f['sellingPrice']);
            if ($listCode !== null && ($list = $this->resolveList($listCode, null)) !== null) {
                $applied = $this->applyListPrice($actor, $list, $type, $id, $product->id, $variantId, (int) $minor, $from, $to, $mode) || $applied;
            } else {
                $applied = $this->applyBasePrice($actor, $type, $id, (int) $minor, $from, $mode) || $applied;
            }
        }

        // Wholesale / VIP map to their configured price lists (§07-§08).
        $applied = $this->applyGroupPrice($actor, $type, $id, $product->id, $variantId, PriceListType::Wholesale, $f['wholesalePrice'] ?? '', $from, $to, $mode, $listCode) || $applied;
        $applied = $this->applyGroupPrice($actor, $type, $id, $product->id, $variantId, PriceListType::Vip, $f['vipPrice'] ?? '', $from, $to, $mode, $listCode) || $applied;

        // Volume ladder step (delegated to the authoritative tier writer).
        if (($f['tierMinQty'] ?? '') !== '') {
            $applied = $this->applyTier($actor, $type, $id, $f, $mode, $listCode, $from, $to) || $applied;
        }

        $row->forceFill([
            'product_id' => $product->id,
            'variant_id' => $variantId,
            'status' => $applied ? 'updated' : 'skipped',
        ])->save();

        return $applied ? 'updated' : 'skipped';
    }

    private function applyBasePrice(User $actor, string $type, int $id, int $minor, ?string $from, string $mode): bool
    {
        if ($mode === 'create' && $this->basePricePresent($type, $id)) {
            return false; // §31: create must not overwrite a manually edited price.
        }

        $result = $this->basePrice->handle($actor, $type, $id, [
            'price_minor' => $minor,
            'source' => PriceHistorySource::Import,
            'reason' => __('pricing.import.reason'),
            'effective_at' => $from ?? now(),
        ]);

        return (bool) $result['changed'];
    }

    private function basePricePresent(string $type, int $id): bool
    {
        if ($type === InventoryBalance::SELLABLE_PRODUCT) {
            $p = Product::query()->whereKey($id)->first();

            return $p !== null && $p->base_price_minor !== null;
        }
        $v = ProductVariant::query()->whereKey($id)->first();

        return $v !== null && (int) $v->price_delta_minor !== 0;
    }

    private function applyGroupPrice(
        User $actor, string $type, int $id, int $productId, ?int $variantId,
        PriceListType $listType, string $major, ?string $from, ?string $to, string $mode, ?string $listCode,
    ): bool {
        if ($major === '') {
            return false;
        }
        $list = $this->resolveList($listCode, $listType);
        if ($list === null) {
            // §31: never invent a list — a group price with no configured list is an error.
            throw new ApiException(422, 'LIST_NOT_AVAILABLE', __('pricing.errors.LIST_NOT_AVAILABLE'));
        }
        $minor = MoneyParser::toMinor($major);

        return $this->applyListPrice($actor, $list, $type, $id, $productId, $variantId, (int) $minor, $from, $to, $mode);
    }

    private function applyListPrice(
        User $actor, PriceList $list, string $type, int $id, int $productId, ?int $variantId,
        int $minor, ?string $from, ?string $to, string $mode,
    ): bool {
        $existing = PriceListItem::query()
            ->where('price_list_id', $list->id)
            ->where('sellable_type', $type)
            ->where('sellable_id', $id)
            ->first();

        if ($mode === 'create' && $existing !== null) {
            return false; // §31: create must not overwrite an existing list price.
        }

        $previous = $existing?->unit_price_minor === null ? null : (int) $existing->unit_price_minor;

        $attrs = [
            'price_list_id' => $list->id,
            'sellable_type' => $type,
            'sellable_id' => $id,
            'product_id' => $productId,
            'variant_id' => $variantId,
            'unit_price_minor' => $minor,
            'currency' => config('lumex.pricing.currency', 'AMD'),
            'valid_from' => $from,
            'valid_to' => $to,
            'updated_by' => $actor->id,
        ];

        if ($existing !== null) {
            $existing->fill($attrs)->save();
        } else {
            $attrs['created_by'] = $actor->id;
            PriceListItem::query()->create($attrs);
        }

        if ($previous !== $minor) {
            PriceHistory::query()->create([
                'sellable_type' => $type,
                'sellable_id' => $id,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'price_list_id' => $list->id,
                'currency' => config('lumex.pricing.currency', 'AMD'),
                'previous_unit_price_minor' => $previous,
                'new_unit_price_minor' => $minor,
                'source' => PriceHistorySource::Import,
                'reason' => __('pricing.import.reason'),
                'effective_at' => $from ?? now(),
                'actor_id' => $actor->id,
                'request_id' => (string) request()->attributes->get('lumex_request_id'),
            ]);
        }

        return true;
    }

    /**
     * @param  array<string, string>  $f
     */
    private function applyTier(User $actor, string $type, int $id, array $f, string $mode, ?string $listCode, ?string $from, ?string $to): bool
    {
        $list = $this->resolveList($listCode, $this->inferTierListType($f));
        if ($list === null) {
            throw new ApiException(422, 'LIST_NOT_AVAILABLE', __('pricing.errors.LIST_NOT_AVAILABLE'));
        }

        $min = Qty::of($f['tierMinQty']);

        $existing = VolumePriceTier::query()
            ->where('price_list_id', $list->id)
            ->where('sellable_type', $type)
            ->where('sellable_id', $id)
            ->where('min_qty', $min)
            ->first();

        if ($mode === 'create' && $existing !== null) {
            return false; // don't clobber an existing ladder step in create mode
        }

        $input = [
            'price_list_id' => $list->id,
            'sellable_type' => $type,
            'sellable_id' => $id,
            'min_qty' => $min,
            'max_qty' => ($f['tierMaxQty'] ?? '') !== '' ? Qty::of($f['tierMaxQty']) : null,
            'percent' => ($f['tierPercent'] ?? '') !== '' ? (int) $f['tierPercent'] : null,
            'unit_price' => ($f['tierPrice'] ?? '') !== '' ? $f['tierPrice'] : null,
            'valid_from' => $from,
            'valid_to' => $to,
        ];

        // percent XOR unit_price — clear the absent one explicitly for the update path.
        if (($f['tierPercent'] ?? '') !== '') {
            $input['unit_price'] = null;
        } else {
            $input['percent'] = null;
        }

        $this->upsertTier->handle($actor, $input, $existing);

        return true;
    }

    /** Which configured list the tier belongs to when no code was supplied. */
    private function inferTierListType(array $f): ?PriceListType
    {
        if (($f['wholesalePrice'] ?? '') !== '') {
            return PriceListType::Wholesale;
        }
        if (($f['vipPrice'] ?? '') !== '') {
            return PriceListType::Vip;
        }

        return PriceListType::Retail;
    }

    private function resolveList(?string $code, ?PriceListType $type): ?PriceList
    {
        $query = PriceList::query()->where('is_active', true);

        if ($code !== null && $code !== '') {
            return $query->where('code', $code)->orderBy('priority')->orderBy('id')->first();
        }
        if ($type !== null) {
            return $query->where('type', $type->value)->orderBy('priority')->orderBy('id')->first();
        }

        return null;
    }

    private function dateOrNull(?string $value): ?string
    {
        return $value === null || $value === '' ? null : $value;
    }

    /**
     * @param  array<string, string>  $f
     */
    private function dedupeKey(array $f): string
    {
        return implode('|', [
            $f['sku'] ?? '',
            $f['variantSku'] ?? '',
            $f['priceList'] ?? '',
            $f['tierMinQty'] ?? '',
        ]);
    }
}
