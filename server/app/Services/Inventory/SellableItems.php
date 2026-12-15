<?php

namespace App\Services\Inventory;

use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\ProductVariant;
use Illuminate\Support\Str;

/**
 * Sellable-item identity resolution (Backend V4 §04).
 *
 * The inventory vocabulary is exactly two kinds: a plain product (no variants)
 * or one variant of a product. This service turns either into the canonical
 * (sellable_type, sellable_id) pair, refuses the ambiguous cases (a product
 * that HAS variants may never hold balances itself — variant availability is
 * only aggregated for presentation), and answers unit questions for the
 * fractional-quantity rules (§07).
 */
final class SellableItems
{
    /**
     * Units that may legally carry fractional quantities. Everything else is
     * indivisible and engine-enforced to whole numbers (§07). Deliberately a
     * whitelist: unknown free-form catalog units default to indivisible.
     */
    private const FRACTIONAL_UNITS = [
        'm', 'mt', 'lm', 'linear_meter', 'linear-meter',
        'm2', 'sqm', 'square_meter', 'square-meter',
        'm3', 'cbm', 'cube_meter',
        'kg', 'g', 't', 'l', 'ml', 'measurement',
    ];

    /**
     * Resolve a sellable pair from its parts.
     *
     * @return array{type: string, id: int, product: Product, variant: ?ProductVariant, unit: string, warehouse_unit: string}
     */
    public function resolve(string $type, int $id): array
    {
        if ($type === InventoryBalance::SELLABLE_VARIANT) {
            $variant = ProductVariant::query()->with('product')->find($id);
            if ($variant === null || $variant->product === null) {
                throw new ApiException(404, 'NOT_FOUND', __('inventory.errors.SELLABLE_NOT_FOUND'));
            }

            return [
                'type' => InventoryBalance::SELLABLE_VARIANT,
                'id' => (int) $variant->id,
                'product' => $variant->product,
                'variant' => $variant,
                'unit' => (string) $variant->product->unit,
                'warehouse_unit' => 'variant',
            ];
        }

        if ($type !== InventoryBalance::SELLABLE_PRODUCT) {
            throw new ApiException(422, 'INVALID_SELLABLE', __('inventory.errors.INVALID_SELLABLE'));
        }

        $product = Product::query()->find($id);
        if ($product === null) {
            throw new ApiException(404, 'NOT_FOUND', __('inventory.errors.SELLABLE_NOT_FOUND'));
        }

        // §04: parent products with variants never hold balances of their own.
        if ($product->variants()->where('is_active', true)->exists()) {
            throw new ApiException(422, 'PRODUCT_HAS_VARIANTS', __('inventory.errors.PRODUCT_HAS_VARIANTS'));
        }

        return [
            'type' => InventoryBalance::SELLABLE_PRODUCT,
            'id' => (int) $product->id,
            'product' => $product,
            'variant' => null,
            'unit' => (string) $product->unit,
            'warehouse_unit' => 'product',
        ];
    }

    /** Resolve from a SKU: variant SKU wins first, then product SKU (§04). */
    public function resolveBySku(string $sku): array
    {
        $variant = ProductVariant::query()->with('product')->where('sku', $sku)->first();
        if ($variant !== null) {
            return $this->resolve(InventoryBalance::SELLABLE_VARIANT, (int) $variant->id);
        }

        $product = Product::query()->where('sku', $sku)->first();
        if ($product === null) {
            throw new ApiException(404, 'NOT_FOUND', __('inventory.errors.SELLABLE_NOT_FOUND'));
        }

        return $this->resolve(InventoryBalance::SELLABLE_PRODUCT, (int) $product->id);
    }

    /** True when the unit forbids fractional quantities (§07). */
    public function isIndivisible(string $unit): bool
    {
        return ! in_array(Str::lower(trim($unit)), self::FRACTIONAL_UNITS, true);
    }
}
