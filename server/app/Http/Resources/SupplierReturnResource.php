<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Models\SupplierReturn;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Supplier return projection (V4 §18 / §23). Inventory-side only — no refund or
 * credit figures are produced or rendered here. Lines reference the original
 * accepted goods-receipt items so future financial reconciliation keeps a hook.
 *
 * @mixin SupplierReturn
 */
final class SupplierReturnResource extends JsonResource
{
    use FormatsInventory;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var SupplierReturn $r */
        $r = $this->resource;

        return [
            'id' => (string) $r->id,
            'returnNumber' => $r->return_number,
            'status' => $r->status?->value,
            'supplierId' => (string) $r->supplier_id,
            'supplierName' => $r->supplier?->name,
            'warehouseId' => (string) $r->warehouse_id,
            'warehouseName' => $r->warehouse?->name,
            'goodsReceiptId' => $r->goods_receipt_id !== null ? (string) $r->goods_receipt_id : null,
            'reason' => $r->reason,
            'notes' => $r->notes,
            'items' => $r->items?->map(fn ($i): array => [
                'id' => (string) $i->id,
                'goodsReceiptItemId' => $i->goods_receipt_item_id !== null ? (string) $i->goods_receipt_item_id : null,
                'sellableType' => $i->sellable_type,
                'sellableId' => (string) $i->sellable_id,
                'sku' => $i->receiptItem?->purchaseOrderItem?->variant?->sku ?? $i->receiptItem?->purchaseOrderItem?->product?->sku,
                'quantity' => $this->qty($i->quantity),
                'reason' => $i->reason,
            ])->all(),
            'issuedBy' => $r->issued_by !== null ? (string) $r->issued_by : null,
            'issuerName' => $r->issuer?->name,
            'issuedAt' => $r->issued_at?->toIso8601String(),
            'createdAt' => $r->created_at?->toIso8601String(),
        ];
    }
}
