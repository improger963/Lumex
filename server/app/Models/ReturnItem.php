<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return item (§34): requested qty vs approved qty vs received qty.
 * Each line tracks the customer's requested return quantity, the admin-approved
 * quantity (may be partial), and the physically received quantity. Quantities are
 * decimal(14,3); no over-return is allowed.
 */
class ReturnItem extends Model
{
    protected $table = 'return_items';

    protected $fillable = [
        'uuid', 'return_request_id', 'order_item_id',
        'requested_qty', 'approved_qty', 'received_qty',
    ];

    protected function casts(): array
    {
        return [
            'requested_qty' => 'decimal:3',
            'approved_qty' => 'decimal:3',
            'received_qty' => 'decimal:3',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $item): void {
            $item->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<OrderItem> */
    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }
}
