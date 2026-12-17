<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of a supplier invoice (V8.2.3 §07 / §08).
 *
 * When a line is matched to a goods receipt item, goods_receipt_item_id is populated
 * and grni_applied_minor records the amount that was settled from GRNI.
 */
class SupplierInvoiceLine extends Model
{
    protected $fillable = [
        'supplier_invoice_id', 'goods_receipt_item_id', 'purchase_order_item_id',
        'sellable_type', 'sellable_id',
        'quantity', 'unit_price_minor', 'discount_minor', 'tax_minor',
        'line_total_minor', 'grni_applied_minor',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'unit_price_minor' => 'integer',
            'discount_minor' => 'integer',
            'tax_minor' => 'integer',
            'line_total_minor' => 'integer',
            'grni_applied_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<SupplierInvoice> */
    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    /** @return BelongsTo<GoodsReceiptItem> */
    public function receiptItem(): BelongsTo
    {
        return $this->belongsTo(GoodsReceiptItem::class, 'goods_receipt_item_id');
    }
}
