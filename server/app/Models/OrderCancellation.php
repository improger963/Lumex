<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Authorized cancellation record (§26). Refund obligation is a V7 placeholder. */
class OrderCancellation extends Model
{
    protected $table = 'order_cancellations';

    protected $fillable = [
        'order_id', 'reason_code', 'reason_note', 'cancelled_by_type', 'cancelled_by_id',
        'restocked', 'physical_already_issued', 'coupon_released', 'refund_obligation',
        'cancelled_at',
    ];

    protected function casts(): array
    {
        return [
            'refund_obligation' => 'array',
            'restocked' => 'boolean',
            'physical_already_issued' => 'boolean',
            'coupon_released' => 'boolean',
            'cancelled_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
