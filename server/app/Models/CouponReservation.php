<?php

namespace App\Models;

use App\Enums\CouponReservationStatus;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Time-boxed coupon hold at the checkout boundary (Backend V5 §19).
 *
 * Rows are created/locked only by the reservation action — validation and
 * cart previews never touch this table (§39). Idempotency_key replays return
 * the original reservation; state transitions run under row locks inside one
 * transaction so usage_limit/per_user_limit cannot race.
 */
class CouponReservation extends Model
{
    use HasUuids;

    protected $table = 'coupon_reservations';

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id', 'coupon_id', 'user_id', 'price_quote_id', 'status', 'idempotency_key',
        'reserved_at', 'expires_at', 'consumed_at', 'released_at', 'release_reason',
    ];

    protected function casts(): array
    {
        return [
            'status' => CouponReservationStatus::class,
            'reserved_at' => 'datetime',
            'expires_at' => 'datetime',
            'consumed_at' => 'datetime',
            'released_at' => 'datetime',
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

    /** @return BelongsTo<PriceQuote> */
    public function quote(): BelongsTo
    {
        return $this->belongsTo(PriceQuote::class, 'price_quote_id');
    }

    /** Effective hold state — Expired derives from the clock, not a job (§19). */
    public function effectiveStatus(?\DateTimeInterface $at = null): CouponReservationStatus
    {
        $at ??= now();

        if ($this->status === CouponReservationStatus::Reserved && $this->expires_at !== null && $this->expires_at <= $at) {
            return CouponReservationStatus::Expired;
        }

        return $this->status;
    }
}
