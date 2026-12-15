<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Models\InventoryTransfer;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Transfer document projection with line detail (V4 §12 / §22). In-transit is
 * derived per line as dispatched − received, never a stored balance (§12).
 *
 * @mixin InventoryTransfer
 */
final class InventoryTransferResource extends JsonResource
{
    use FormatsInventory;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InventoryTransfer $t */
        $t = $this->resource;

        return [
            'id' => (string) $t->id,
            'referenceNumber' => $t->reference_number,
            'status' => $t->status?->value,
            'fromWarehouseId' => (string) $t->from_warehouse_id,
            'fromWarehouseName' => $t->fromWarehouse?->name,
            'toWarehouseId' => (string) $t->to_warehouse_id,
            'toWarehouseName' => $t->toWarehouse?->name,
            'notes' => $t->notes,
            'cancellationReason' => $t->cancellation_reason,
            'inTransit' => $this->qty($t->inTransitQty()),
            'items' => $t->items?->map(fn ($i): array => [
                'id' => (string) $i->id,
                'sellableType' => $i->sellable_type,
                'sellableId' => (string) $i->sellable_id,
                'productId' => (string) $i->product_id,
                'variantId' => $i->variant_id !== null ? (string) $i->variant_id : null,
                'sku' => $i->variant?->sku ?? $i->product?->sku,
                'productName' => $i->product?->localized('name'),
                'requestedQty' => $this->qty($i->requested_qty),
                'dispatchedQty' => $this->qty($i->dispatched_qty),
                'receivedQty' => $this->qty($i->received_qty),
                'inTransitQty' => $this->qty($i->inTransitQty()),
            ])->all(),
            'approvedAt' => $t->approved_at?->toIso8601String(),
            'dispatchedAt' => $t->dispatched_at?->toIso8601String(),
            'receivedAt' => $t->received_at?->toIso8601String(),
            'cancelledAt' => $t->cancelled_at?->toIso8601String(),
            'version' => (int) $t->version,
            'createdAt' => $t->created_at?->toIso8601String(),
            'updatedAt' => $t->updated_at?->toIso8601String(),
        ];
    }
}
