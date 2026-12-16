<?php

namespace App\Models;

use App\Enums\CartStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * A shopping cart (Backend V6 §04-§06). Guest carts are addressed only through
 * their opaque `guest_token`; customer carts are unique-live per user and sync
 * across devices. Prices/availability are NEVER stored as truth here — the
 * quoted_* columns on items are an advisory cache; every total is re-derived by
 * PricingEngine on read (§08/§09).
 */
class Cart extends Model
{
    protected $table = 'carts';

    protected $fillable = [
        'uuid', 'user_id', 'guest_token', 'status', 'currency', 'coupon_code', 'note',
        'merged_into_cart_id', 'expires_at', 'last_seen_at', 'version',
    ];

    protected $hidden = ['guest_token', 'user_id'];

    protected function casts(): array
    {
        return [
            'status' => CartStatus::class,
            'expires_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $cart): void {
            $cart->uuid ??= (string) Str::uuid();
        });
    }

    /** @return HasMany<CartItem> */
    public function items(): HasMany
    {
        return $this->hasMany(CartItem::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @param  Builder<self>  $query */
    public function scopeLive(Builder $query): Builder
    {
        return $query->where('status', CartStatus::Active);
    }

    public function isGuest(): bool
    {
        return $this->user_id === null;
    }
}
