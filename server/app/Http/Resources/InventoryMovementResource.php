<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\InventoryMovement;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Append-only ledger row projection (V4 §08 / §22). The full before/after audit
 * trail is exposed to staff; per-movement cost is confidential and rendered only
 * for a products.costPrice holder (§24).
 *
 * @mixin InventoryMovement
 */
final class InventoryMovementResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InventoryMovement $m */
        $m = $this->resource;
        $costed = $this->maySeeCost($request);

        return [
            'id' => (string) $m->id,
            'type' => $m->type?->value,
            'isPhysical' => (bool) $m->is_physical,
            'sellableType' => $m->sellable_type,
            'sellableId' => (string) $m->sellable_id,
            'productId' => (string) $m->product_id,
            'variantId' => $m->variant_id !== null ? (string) $m->variant_id : null,
            'sku' => $m->variant?->sku ?? $m->product?->sku,
            'productName' => $m->product?->localized('name'),
            'warehouseId' => $m->warehouse_id !== null ? (string) $m->warehouse_id : null,
            'warehouseName' => $m->warehouse?->name,
            'quantity' => $this->qty($m->quantity),
            'onHandBefore' => $this->qty($m->on_hand_before),
            'onHandAfter' => $this->qty($m->on_hand_after),
            'reservedBefore' => $this->qty($m->reserved_before),
            'reservedAfter' => $this->qty($m->reserved_after),
            'referenceType' => $m->reference_type,
            'referenceId' => $m->reference_id,
            'referenceNumber' => $m->reference_number,
            'reason' => $m->reason,
            'note' => $m->note,
            'unitCost' => $costed ? $this->major($m->unit_cost_minor) : null,
            'currency' => $m->currency,
            'actorId' => $m->actor_id !== null ? (string) $m->actor_id : null,
            'actorName' => $m->actor?->name,
            'createdAt' => $m->created_at?->toIso8601String(),
        ];
    }
}
