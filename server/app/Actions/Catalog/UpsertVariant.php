<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\AttributeValueResolver;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create / update a product variant (V3 §11).
 *
 * Establishes a consistent sellable-item identity (variant SKU) while leaving
 * stock to V4. The combination axes are normalised into a deterministic
 * combo_key so duplicate colour/finish/size permutations on the same product are
 * refused (mirroring the product_variants unique index) rather than silently
 * coalesced.
 *
 * A variant is a sellable in its own right, so its identifiers are reserved
 * across BOTH families: `sku` is UNIQUE on product_variants and on products, and
 * two rows sharing one article number are indistinguishable to a scanner, an
 * import and `SellableItems::resolveBySku()`. The cross-type checks below close
 * the gap that per-table uniqueness leaves open. Barcode follows the same rule.
 */
final class UpsertVariant
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly AttributeValueResolver $resolver,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     * @param  Product|null  $retires  a product whose SKU/barcode are being TRANSFERRED
     *                                 into this variant by a conversion, so reserving them is not a duplicate
     *                                 identity (ConvertProductToVariant)
     */
    public function handle(User $actor, Product $product, ?ProductVariant $variant, array $input, ?Product $retires = null): ProductVariant
    {
        $isCreate = $variant === null;
        $sku = trim((string) ($input['sku'] ?? $variant?->sku ?? ''));

        $result = DB::transaction(function () use ($actor, $product, $variant, $input, $isCreate, $sku, $retires): ProductVariant {
            if ($sku === '') {
                throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.SKU_TAKEN'));
            }
            if (ProductVariant::query()->where('sku', $sku)->when($variant, fn ($q) => $q->where('id', '!=', $variant->id))->exists()) {
                throw new ApiException(409, 'SKU_TAKEN', __('catalog.errors.SKU_TAKEN'));
            }
            // Same article number already carried by a standalone product (including a
            // soft-deleted one — products_sku_unique covers those, see BUG-001). A
            // conversion excludes the retiring row: its SKU moves, it is not copied.
            if (Product::withTrashed()->where('sku', $sku)->where('id', '!=', $product->id)
                ->when($retires, fn ($q) => $q->where('id', '!=', $retires->id))->exists()) {
                throw new ApiException(409, 'SKU_TAKEN', __('catalog.errors.SKU_TAKEN'));
            }
            $barcode = array_key_exists('barcode', $input)
                ? (trim((string) $input['barcode']) !== '' ? trim((string) $input['barcode']) : null)
                : $variant?->barcode;
            if ($barcode !== null) {
                $barcodeClash = ProductVariant::query()
                    ->where('barcode', $barcode)
                    ->when($variant, fn ($q) => $q->where('id', '!=', $variant->id))
                    ->exists()
                    || Product::withTrashed()->where('barcode', $barcode)
                        ->when($retires, fn ($q) => $q->where('id', '!=', $retires->id))->exists();
                if ($barcodeClash) {
                    throw new ApiException(409, 'BARCODE_TAKEN', __('catalog.errors.BARCODE_TAKEN'));
                }
            }

            $combination = $this->combination($input);
            // A partial update that omits every combination axis must preserve
            // the recorded combination instead of resetting it to the bare
            // 'default' key, which would silently disable duplicate refusal.
            if ($combination === [] && $variant !== null
                && ! array_key_exists('combination', $input)
                && ! array_key_exists('color', $input)
                && ! array_key_exists('finish', $input)
                && ! array_key_exists('size', $input)) {
                $combination = (array) ($variant->combination ?? []);
            }
            $comboKey = $this->comboKey($combination);

            $clash = ProductVariant::query()
                ->where('product_id', $product->id)
                ->where('combo_key', $comboKey)
                ->when($variant, fn ($q) => $q->where('id', '!=', $variant->id))
                ->exists();
            if ($clash) {
                throw new ApiException(409, 'DUPLICATE_VARIANT', __('catalog.errors.DUPLICATE_VARIANT'));
            }

            $attrs = [
                'product_id' => $product->id,
                'sku' => $sku,
                'barcode' => $barcode,
                'combo_key' => $comboKey,
                'combination' => $combination,
                'finish' => $input['finish'] ?? $combination['finish'] ?? $variant?->finish,
                'size' => $input['size'] ?? $combination['size'] ?? $variant?->size,
                'is_active' => (bool) ($input['isActive'] ?? $variant?->is_active ?? true),
                'sort_order' => (int) ($input['order'] ?? $variant?->sort_order ?? 0),
            ];
            // The variant's own localized label. An absent key preserves the recorded
            // one; an explicit blank clears it so the combination-derived label shows
            // again instead of a stale name the operator already removed.
            if (array_key_exists('label', $input)) {
                $attrs['label'] = $this->label($input['label']);
            }
            // A partial update that omits the price delta preserves the recorded
            // one; a create without a delta starts at zero.
            $deltaMinor = $this->toMinor($input['priceDelta'] ?? null);
            if ($isCreate) {
                $attrs['price_delta_minor'] = $deltaMinor ?? 0;
            } elseif ($deltaMinor !== null) {
                $attrs['price_delta_minor'] = $deltaMinor;
            }
            if (array_key_exists('colorHex', $input)) {
                $attrs['color_hex'] = $input['colorHex'] !== null && $input['colorHex'] !== ''
                    ? ltrim((string) $input['colorHex'], '#')
                    : null;
            }
            if (array_key_exists('dimensions', $input)) {
                $attrs['dimensions'] = $input['dimensions'];
            }
            // Per-variant purchase cost (acquisition data, admin-only): an
            // explicit null clears the recorded cost, an absent key preserves it.
            if (array_key_exists('cost', $input)) {
                $attrs['cost_minor'] = $this->toMinor($input['cost']);
            }

            if ($isCreate) {
                $variant = ProductVariant::query()->create($attrs);
            } else {
                $variant->forceFill($attrs)->save();
            }

            // Variant-specific specifications (§3). Only the codes actually sent are
            // touched, so a sparse edit never erases a saved override, and the write
            // goes through the one attribute encode path the product editor uses.
            if (array_key_exists('attributes', $input) && is_array($input['attributes'])) {
                $this->resolver->replaceForVariant((int) $product->id, (int) $variant->id, $input['attributes']);
            }

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'variant.changed',
                'variant',
                (string) $variant->id,
                [(string) $product->id, (string) $variant->id],
                $actor,
                hint: ['productId' => (string) $product->id, 'sku' => $variant->sku],
                auditMeta: ['sku' => $variant->sku, 'combo' => $comboKey],
                adminOnly: ! $product->isPublished(),
            );

            return $variant->refresh();
        });

        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('availability');
        $this->cache->forgetEntity('product', (string) $product->id);

        return $result;
    }

    /**
     * Normalise a localized {hy,ru} label. Empty in every locale becomes null so
     * the projection falls back to the combination-derived label.
     *
     * @return array<string, string>|null
     */
    private function label(mixed $label): ?array
    {
        if (! is_array($label)) {
            return null;
        }
        $clean = array_filter(array_map(
            static fn ($value) => is_scalar($value) ? trim((string) $value) : '',
            array_intersect_key($label, ['hy' => 1, 'ru' => 1]),
        ), static fn (string $value): bool => $value !== '');

        return $clean === [] ? null : $clean;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, string>
     */
    private function combination(array $input): array
    {
        $raw = (array) ($input['combination'] ?? []);
        // Top-level finish / size are first-class combination axes (§11).
        foreach (['color', 'finish', 'size'] as $axis) {
            if (! empty($input[$axis])) {
                $raw[$axis] = (string) $input[$axis];
            }
        }

        return array_filter(
            array_map(static fn ($v) => is_scalar($v) ? trim((string) $v) : null, $raw),
            static fn ($v) => $v !== null && $v !== '',
        );
    }

    /**
     * @param  array<string, string>  $combination
     */
    private function comboKey(array $combination): string
    {
        ksort($combination);
        $parts = [];
        foreach ($combination as $axis => $value) {
            $parts[] = mb_strtolower($axis).'='.mb_strtolower($value);
        }

        return implode('|', $parts) ?: 'default';
    }
}
