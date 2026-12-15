<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Models\InventoryReservation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Reservation projection (V4 §10 / §22). Held quantities are confidential — this
 * resource is admin-channel only and never rendered on the public storefront.
 *
 * @mixin InventoryReservation
 */
final class InventoryReservationResource extends JsonResource
{
    use FormatsInventory;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InventoryReservation $r */
        $r = $this->resource;

        return [
            'id' => (string) $r->id,
            'sellableType' => $r->sellable_type,
            'sellableId' => (string) $r->sellable_id,
            'productId' => (string) $r->product_id,
            'variantId' => $r->variant_id !== null ? (string) $r->variant_id : null,
            'sku' => $r->variant?->sku ?? $r->product?->sku,
            'warehouseId' => (string) $r->warehouse_id,
            'warehouseName' => $r->warehouse?->name,
            'quantity' => $this->qty($r->quantity),
            'status' => $r->status?->value,
            'referenceType' => $r->reference_type,
            'referenceId' => $r->reference_id,
            'heldBy' => $r->user_id !== null ? (string) $r->user_id : null,
            'expiresAt' => $r->expires_at?->toIso8601String(),
            'releasedAt' => $r->released_at?->toIso8601String(),
            'consumedAt' => $r->consumed_at?->toIso8601String(),
            'expiredAt' => $r->expired_at?->toIso8601String(),
            'version' => (int) $r->version,
            'createdAt' => $r->created_at?->toIso8601String(),
        ];
    }
}
