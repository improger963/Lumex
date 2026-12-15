<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Purchase order projection (V4 §16 / §23). Aligned with the storefront
 * `PurchaseView` (supplierName, lines[].unitCost, status) while adding the
 * commercial totals. unitCost and every *_minor amount are confidential — the
 * monetary detail renders only for a products.costPrice / purchases holder and
 * never leaves the admin channel (§24).
 *
 * @mixin PurchaseOrder
 */
final class PurchaseOrderResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PurchaseOrder $o */
        $o = $this->resource;
        $costed = $this->maySeeCost($request);

        return [
            'id' => (string) $o->id,
            'poNumber' => $o->po_number,
            'status' => $o->status?->value,
            'supplierId' => (string) $o->supplier_id,
            'supplierName' => $o->supplier?->name,
            'warehouseId' => (string) $o->warehouse_id,
            'warehouseName' => $o->warehouse?->name,
            'currency' => $o->currency,
            'exchangeRate' => $this->qty($o->exchange_rate),
            'orderDate' => $o->order_date?->toDateString(),
            'expectedDate' => $o->expected_date?->toDateString(),
            'notes' => $o->notes,
            'cancellationReason' => $o->cancellation_reason,
            // Minor-unit totals are confidential commercial figures (§24).
            'subtotal' => $costed ? $this->major($o->subtotal_minor) : null,
            'discount' => $costed ? $this->major($o->discount_minor) : null,
            'tax' => $costed ? $this->major($o->tax_minor) : null,
            'shipping' => $costed ? $this->major($o->shipping_minor) : null,
            'total' => $costed ? $this->major($o->total_minor) : null,
            'lines' => $o->items?->map(function ($i) use ($costed): array {
                /** @var PurchaseOrderItem $i */
                return [
                    'id' => (string) $i->id,
                    'productId' => (string) $i->product_id,
                    'variantId' => $i->variant_id !== null ? (string) $i->variant_id : null,
                    'sellableType' => $i->sellable_type,
                    'sellableId' => (string) $i->sellable_id,
                    'sku' => $i->variant?->sku ?? $i->product?->sku,
                    'name' => $i->product?->localized('name'),
                    'quantity' => $this->qty($i->qty_ordered),
                    'received' => $this->qty($i->qty_received),
                    'outstanding' => $this->qty($i->outstandingQty()),
                    'unitCost' => $costed ? $this->major($i->unit_price_minor) : null,
                    'taxRate' => $this->qty($i->tax_rate),
                ];
            })->all(),
            'actorId' => $o->created_by !== null ? (string) $o->created_by : null,
            'approvedAt' => $o->approved_at?->toIso8601String(),
            'orderedAt' => $o->ordered_at?->toIso8601String(),
            'receivedAt' => $o->received_at?->toIso8601String(),
            'closedAt' => $o->closed_at?->toIso8601String(),
            'cancelledAt' => $o->cancelled_at?->toIso8601String(),
            'version' => (int) $o->version,
            'createdAt' => $o->created_at?->toIso8601String(),
            'updatedAt' => $o->updated_at?->toIso8601String(),
        ];
    }
}
