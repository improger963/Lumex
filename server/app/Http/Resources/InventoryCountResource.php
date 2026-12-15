<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Models\InventoryCount;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Inventory count document projection (V4 §13 / §22). Expected quantities are the
 * server-side snapshot; differences are recomputed on record and turned into
 * Adjustment movements only at approval. Discrepancy costs are never exposed
 * unless the caller holds products.costPrice (§24).
 *
 * @mixin InventoryCount
 */
final class InventoryCountResource extends JsonResource
{
    use FormatsInventory;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InventoryCount $c */
        $c = $this->resource;

        return [
            'id' => (string) $c->id,
            'referenceNumber' => $c->reference_number,
            'scope' => $c->scope,
            'status' => $c->status?->value,
            'name' => $c->name,
            'notes' => $c->notes,
            'warehouseId' => (string) $c->warehouse_id,
            'warehouseName' => $c->warehouse?->name,
            'items' => $c->items?->map(fn ($i): array => [
                'id' => (string) $i->id,
                'sellableType' => $i->sellable_type,
                'sellableId' => (string) $i->sellable_id,
                'productId' => (string) $i->product_id,
                'variantId' => $i->variant_id !== null ? (string) $i->variant_id : null,
                'sku' => $i->variant?->sku ?? $i->product?->sku,
                'productName' => $i->product?->localized('name'),
                'expectedQty' => $this->qty($i->expected_qty),
                'countedQty' => $this->qty($i->counted_qty),
                'differenceQty' => $this->qty($i->difference_qty),
                'hasDiscrepancy' => $i->hasDiscrepancy(),
                'note' => $i->note,
            ])->all(),
            'startedAt' => $c->started_at?->toIso8601String(),
            'submittedAt' => $c->submitted_at?->toIso8601String(),
            'completedAt' => $c->approved_at?->toIso8601String() ?? $c->completed_at?->toIso8601String(),
            'cancelledAt' => $c->cancelled_at?->toIso8601String(),
            'version' => (int) $c->version,
            'createdAt' => $c->created_at?->toIso8601String(),
            'updatedAt' => $c->updated_at?->toIso8601String(),
        ];
    }
}
