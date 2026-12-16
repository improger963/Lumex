<?php

namespace App\Models;

use App\Enums\PriceQuotePurpose;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * Authoritative price quote snapshot (Backend V5 §22 / §24).
 *
 * One shape for every consumer — storefront single-price resolution, cart
 * validation, admin preview and (later) checkout all read quotes, so there is
 * exactly one pricing output per input. Rows are immutable once written:
 * `snapshot` carries the full computed breakdown (applied promotions, rejected
 * reasons, tier, allocation, tax split) and `pricing_revision` pins the data
 * version it was computed against. public_id is the client-facing identifier;
 * internal ids never leak.
 */
class PriceQuote extends Model
{
    protected $table = 'price_quotes';

    protected $fillable = [
        'public_id', 'reference', 'user_id', 'purpose', 'currency', 'pricing_revision',
        'tax_mode', 'tax_rate', 'coupon_code',
        'subtotal_minor', 'discount_minor', 'tax_minor', 'total_minor',
        'snapshot', 'idempotency_key', 'expires_at', 'created_by',
    ];

    protected $hidden = ['reference', 'created_by'];

    protected function casts(): array
    {
        return [
            'purpose' => PriceQuotePurpose::class,
            'pricing_revision' => 'integer',
            'tax_rate' => 'decimal:2',
            'subtotal_minor' => 'integer',
            'discount_minor' => 'integer',
            'tax_minor' => 'integer',
            'total_minor' => 'integer',
            'snapshot' => 'array',
            'expires_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        // Snapshots are immutable; the uuid is minted server-side (§24).
        static::updating(fn () => false);
        static::deleting(fn () => false);
        static::creating(function (self $quote): void {
            $quote->public_id ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<PriceQuoteItem> */
    public function items(): HasMany
    {
        return $this->hasMany(PriceQuoteItem::class);
    }

    public function isExpired(?\DateTimeInterface $at = null): bool
    {
        $at ??= now();

        return $this->expires_at !== null && $this->expires_at <= $at;
    }

    /** Staleness is a plain integer comparison against the live revision (§24). */
    public function isStale(): bool
    {
        return $this->pricing_revision < PricingRevision::current();
    }
}
