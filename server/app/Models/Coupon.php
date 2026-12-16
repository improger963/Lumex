<?php

namespace App\Models;

use App\Enums\CouponBenefitType;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Coupon code (Backend V5 §18).
 *
 * Codes are stored normalized (upper-case, trimmed, charset-validated at
 * write) with a unique index; public validation is exact-match plus a uniform
 * invalid response plus rate limiting so the endpoint cannot enumerate codes.
 * A coupon either carries its own percent/fixed benefit (V1 client contract)
 * or delegates to a linked promotion via the requires_coupon condition.
 */
class Coupon extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'code', 'name', 'promotion_id', 'benefit_type', 'percent', 'amount_minor',
        'cap_minor', 'currency', 'is_active', 'starts_at', 'expires_at',
        'min_subtotal_minor', 'usage_limit', 'per_user_limit', 'used_count',
        'customer_group', 'first_order_only', 'internal_notes', 'version',
        'created_by', 'updated_by',
    ];

    protected $hidden = ['internal_notes', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return [
            'benefit_type' => CouponBenefitType::class,
            'percent' => 'integer',
            'amount_minor' => 'integer',
            'cap_minor' => 'integer',
            'is_active' => 'boolean',
            'starts_at' => 'datetime',
            'expires_at' => 'datetime',
            'min_subtotal_minor' => 'integer',
            'usage_limit' => 'integer',
            'per_user_limit' => 'integer',
            'used_count' => 'integer',
            'first_order_only' => 'boolean',
            'version' => 'integer',
        ];
    }

    /** Normalize a raw operator/customer code to its storage form. */
    public static function normalizeCode(string $code): string
    {
        return strtoupper(trim($code));
    }

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }

    /** @return HasMany<CouponReservation> */
    public function reservations(): HasMany
    {
        return $this->hasMany(CouponReservation::class);
    }

    /** @return HasMany<CouponTarget> */
    public function targets(): HasMany
    {
        return $this->hasMany(CouponTarget::class);
    }

    /** @return HasMany<CouponRedemption> */
    public function redemptions(): HasMany
    {
        return $this->hasMany(CouponRedemption::class);
    }

    /** Window + active check mirroring the client's invalid reasons (§18). */
    public function isRedeemableAt(?\DateTimeInterface $at = null): bool
    {
        $at ??= now();

        return $this->is_active
            && ($this->starts_at === null || $this->starts_at <= $at)
            && ($this->expires_at === null || $this->expires_at > $at);
    }

    public function scopeLookup(Builder $query, string $rawCode): Builder
    {
        return $query->where('code', self::normalizeCode($rawCode));
    }
}
