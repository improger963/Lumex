<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Refund allocation (§38): item-level breakdown of a refund.
 * Each allocation records the unit price × returned quantity plus all commercial
 * allocations (line discount, cart allocation, tax) from the immutable order snapshot.
 * Deterministic remainder allocation prevents over-refunding.
 */
class RefundAllocation extends Model
{
    protected $table = 'refund_allocations';

    protected $fillable = [
        'uuid', 'refund_id', 'order_item_id', 'quantity',
        'unit_base_minor', 'unit_applied_minor', 'line_discount_minor',
        'cart_allocation_minor', 'tax_alloc_minor', 'line_total_minor', 'snapshot',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'unit_base_minor' => 'integer',
            'unit_applied_minor' => 'integer',
            'line_discount_minor' => 'integer',
            'cart_allocation_minor' => 'integer',
            'tax_alloc_minor' => 'integer',
            'line_total_minor' => 'integer',
            'snapshot' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $alloc): void {
            $alloc->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Refund> */
    public function refund(): BelongsTo
    {
        return $this->belongsTo(Refund::class);
    }

    /** @return BelongsTo<OrderItem> */
    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }
}
