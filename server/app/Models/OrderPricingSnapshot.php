<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The single immutable commercial record of an order (§19). Written once at
 * placement from QuoteResult::snapshot(); a later price/promo/tax change must
 * never rewrite it. Rows refuse update and delete to make that guarantee real.
 */
class OrderPricingSnapshot extends Model
{
    protected $table = 'order_pricing_snapshots';

    protected $fillable = [
        'order_id', 'pricing_revision', 'customer_group', 'price_list_refs',
        'promotion_refs', 'coupon_refs', 'subtotal_minor', 'discount_minor', 'tax_minor',
        'tax_breakdown', 'delivery_fee_minor', 'rounding_minor', 'total_minor', 'currency',
        'lines_snapshot', 'calculated_at',
    ];

    protected function casts(): array
    {
        return [
            'price_list_refs' => 'array',
            'promotion_refs' => 'array',
            'coupon_refs' => 'array',
            'tax_breakdown' => 'array',
            'lines_snapshot' => 'array',
            'subtotal_minor' => 'integer',
            'discount_minor' => 'integer',
            'tax_minor' => 'integer',
            'delivery_fee_minor' => 'integer',
            'rounding_minor' => 'integer',
            'total_minor' => 'integer',
            'calculated_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => false);
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
