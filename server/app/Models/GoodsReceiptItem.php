<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One received line of a goods receipt (Backend V4 §17).
 *
 * qty_accepted is the only figure that reaches the shelf; rejected units stay
 * off the balance with a reason. unit_cost_minor copies the approved PO price
 * so cost valuation is driven by verified purchase data, never by current
 * supplier prices (§17 / §19).
 */
class GoodsReceiptItem extends Model
{
    protected $fillable = [
        'goods_receipt_id', 'purchase_order_item_id', 'sellable_type', 'sellable_id',
        'qty_received', 'qty_accepted', 'qty_rejected', 'unit_cost_minor', 'rejection_reason',
    ];

    protected function casts(): array
    {
        return [
            'unit_cost_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<GoodsReceipt> */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(GoodsReceipt::class, 'goods_receipt_id');
    }

    /** @return BelongsTo<PurchaseOrderItem> */
    public function purchaseOrderItem(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrderItem::class);
    }
}
