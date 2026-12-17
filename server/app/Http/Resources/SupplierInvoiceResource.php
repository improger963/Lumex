<?php

namespace App\Http\Resources;

use App\Models\SupplierInvoice;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin SupplierInvoice */
final class SupplierInvoiceResource extends JsonResource
{
    public function __construct(
        SupplierInvoice $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var SupplierInvoice $inv */
        $inv = $this->resource;

        $row = [
            'id' => (string) $inv->id,
            'uuid' => $inv->uuid,
            'invoiceNumber' => $inv->invoice_number,
            'supplierId' => (string) $inv->supplier_id,
            'supplierName' => $inv->supplier?->name,
            'purchaseOrderId' => $inv->purchase_order_id ? (string) $inv->purchase_order_id : null,
            'currency' => $inv->currency,
            'invoiceDate' => $inv->invoice_date?->toDateString(),
            'dueDate' => $inv->due_date?->toDateString(),
            'totalMinor' => (int) $inv->total_minor,
            'status' => $inv->status?->value,
            'statusLabel' => $inv->status?->label(),
            'version' => (int) $inv->version,
        ];

        if ($this->detail) {
            $row['subtotalMinor'] = (int) $inv->subtotal_minor;
            $row['taxMinor'] = (int) $inv->tax_minor;
            $row['discountMinor'] = (int) $inv->discount_minor;
            $row['matchResult'] = $inv->match_result;
            $row['notes'] = $inv->notes;
            $row['recognizedAt'] = $inv->recognized_at?->toIso8601String();
            $row['submittedAt'] = $inv->submitted_at?->toIso8601String();
            $row['createdAt'] = $inv->created_at?->toIso8601String();
            $row['lines'] = $inv->relationLoaded('lines')
                ? $inv->lines->map(fn ($l): array => [
                    'id' => (string) $l->id,
                    'goodsReceiptItemId' => $l->goods_receipt_item_id ? (string) $l->goods_receipt_item_id : null,
                    'quantity' => (float) $l->quantity,
                    'unitPriceMinor' => (int) $l->unit_price_minor,
                    'taxMinor' => (int) $l->tax_minor,
                    'lineTotalMinor' => (int) $l->line_total_minor,
                    'grniAppliedMinor' => (int) $l->grni_applied_minor,
                ])->all()
                : null;
        }

        return $row;
    }
}
