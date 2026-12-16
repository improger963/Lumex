<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Immutable coupon redemption history row (Backend V5 §19 / §24).
 *
 * Written in the same transaction that consumes a reservation or counts a
 * direct redemption; idempotency_key makes replays no-ops. per_user_limit
 * rechecks count these rows (the atomic used_count is only the fast path), so
 * redemptions are never deleted — corrections create releasing rows upstream.
 */
class CouponRedemption extends Model
{
    protected $table = 'coupon_redemptions';

    protected $fillable = [
        'coupon_id', 'user_id', 'subject_type', 'subject_id',
        'reservation_id', 'discount_minor', 'idempotency_key', 'redeemed_at',
    ];

    protected function casts(): array
    {
        return [
            'subject_id' => 'integer',
            'discount_minor' => 'integer',
            'redeemed_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Coupon> */
    public function coupon(): BelongsTo
    {
        return $this->belongsTo(Coupon::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
