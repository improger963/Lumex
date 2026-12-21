<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\GoodsReceipt;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Goods receipt projection (V4 §17 / §23). Only accepted quantities hit the
 * shelf; rejected quantities carry a reason. Line unit costs are confidential
 * and rendered only for a products.costPrice holder (§24).
 *
 * @mixin GoodsReceipt
 */
final class GoodsReceiptResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var GoodsReceipt $r */
        $r = $this->resource;
        $costed = $this->maySeeCost($request);

        return [
            'id' => (string) $r->id,
            'receiptNumber' => $r->receipt_number,
            'status' => $r->status?->value,
            'purchaseOrderId' => (string) $r->purchase_order_id,
            'warehouseId' => (string) $r->warehouse_id,
            'warehouseName' => $r->warehouse?->name,
            'supplierDeliveryRef' => $r->supplier_delivery_ref,
            'notes' => $r->notes,
            'items' => $r->items?->map(fn ($i): array => [
                'id' => (string) $i->id,
                'purchaseOrderItemId' => (string) $i->purchase_order_item_id,
                'sellableType' => $i->sellable_type,
                'sellableId' => (string) $i->sellable_id,
                // the purchase-order line carries the product, so a variant line
                // still reports the product it was received for.
                'productId' => $i->purchaseOrderItem?->product_id !== null
                    ? (string) $i->purchaseOrderItem->product_id
                    : null,
                'sku' => $i->purchaseOrderItem?->variant?->sku ?? $i->purchaseOrderItem?->product?->sku,
                'qtyReceived' => $this->qty($i->qty_received),
                'qtyAccepted' => $this->qty($i->qty_accepted),
                'qtyRejected' => $this->qty($i->qty_rejected),
                'rejectionReason' => $i->rejection_reason,
                'unitCost' => $costed ? $this->major($i->unit_cost_minor) : null,
            ])->all(),
            'receivedBy' => $r->received_by !== null ? (string) $r->received_by : null,
            'receiverName' => $r->receiver?->name,
            'receivedAt' => $r->received_at?->toIso8601String(),
            'cancelledAt' => $r->cancelled_at?->toIso8601String(),
            'createdAt' => $r->created_at?->toIso8601String(),
        ];
    }
}
