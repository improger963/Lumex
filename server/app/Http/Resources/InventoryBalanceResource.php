<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\InventoryBalance;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Per-warehouse balance row for the admin inventory view (V4 §22). Availability
 * (on_hand − reserved) is derived, never stored. avgCost is confidential and
 * only rendered for a products.costPrice holder (§24).
 *
 * @mixin InventoryBalance
 */
final class InventoryBalanceResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InventoryBalance $b */
        $b = $this->resource;
        $costed = $this->maySeeCost($request);

        return [
            'id' => (string) $b->id,
            'sellableType' => $b->sellable_type,
            'sellableId' => (string) $b->sellable_id,
            'productId' => (string) $b->product_id,
            'variantId' => $b->variant_id !== null ? (string) $b->variant_id : null,
            'sku' => $b->variant?->sku ?? $b->product?->sku,
            'productName' => $b->product?->localized('name'),
            'warehouseId' => (string) $b->warehouse_id,
            'warehouseName' => $b->warehouse?->name,
            // §21 — a deactivated warehouse holds archived stock: it is on hand
            // but it is not sellable, and the row has to say so.
            'warehouseIsActive' => (bool) ($b->warehouse?->is_active ?? true),
            'onHand' => $this->qty($b->on_hand_qty),
            'reserved' => $this->qty($b->reserved_qty),
            'incoming' => $this->qty($b->incoming_qty),
            'available' => $this->qty($b->availableQty()),
            'reorderQty' => $this->qty($b->reorder_qty),
            'minStockQty' => $this->qty($b->min_stock_qty),
            'maxStockQty' => $this->qty($b->max_stock_qty),
            'currency' => $b->currency,
            'avgCost' => $costed ? $this->major($b->avg_cost_minor) : null,
            'isLowStock' => $b->isLowStock(),
            'isOutOfStock' => $b->isOutOfStock(),
            'version' => (int) $b->version,
            'updatedAt' => $b->updated_at?->toIso8601String(),
        ];
    }
}
