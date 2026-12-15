<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One returned line of a supplier return (Backend V4 §18).
 *
 * quantity is capped by the eligible (received − already returned) amount for
 * the referenced receipt line — enforced in the CreateSupplierReturn action.
 */
class SupplierReturnItem extends Model
{
    protected $fillable = [
        'supplier_return_id', 'goods_receipt_item_id', 'sellable_type', 'sellable_id',
        'quantity', 'reason',
    ];

    /** @return BelongsTo<SupplierReturn> */
    public function supplierReturn(): BelongsTo
    {
        return $this->belongsTo(SupplierReturn::class);
    }

    /** @return BelongsTo<GoodsReceiptItem> */
    public function receiptItem(): BelongsTo
    {
        return $this->belongsTo(GoodsReceiptItem::class, 'goods_receipt_item_id');
    }
}
