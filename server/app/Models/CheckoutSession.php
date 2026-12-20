<?php

namespace App\Models;

use App\Enums\CheckoutStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * A persistent checkout session (§11/§14). Bridges a cart to a placed order and
 * freezes the last authoritative quote + delivery/payment snapshots. The quote
 * blob is a cache only — placement re-runs PricingEngine and compares revisions.
 */
class CheckoutSession extends Model
{
    protected $table = 'checkout_sessions';

    protected $fillable = [
        'uuid', 'cart_id', 'user_id', 'guest_token', 'status', 'currency',
        'contact_name', 'contact_phone', 'contact_email',
        'delivery_method', 'delivery_region', 'payment_method', 'customer_address_id',
        'quote_snapshot', 'quote_pricing_revision', 'delivery_snapshot', 'payment_snapshot',
        'placed_order_id', 'expires_at', 'version',
    ];

    protected $hidden = ['guest_token', 'user_id'];

    protected function casts(): array
    {
        return [
            'status' => CheckoutStatus::class,
            'quote_snapshot' => 'array',
            'delivery_snapshot' => 'array',
            'payment_snapshot' => 'array',
            'quote_pricing_revision' => 'integer',
            'expires_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $s): void {
            $s->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Cart> */
    public function cart(): BelongsTo
    {
        return $this->belongsTo(Cart::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<CustomerAddress> */
    public function address(): BelongsTo
    {
        return $this->belongsTo(CustomerAddress::class, 'customer_address_id');
    }
}
