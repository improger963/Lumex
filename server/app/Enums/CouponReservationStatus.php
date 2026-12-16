<?php

namespace App\Enums;

/**
 * Coupon reservation lifecycle (Backend V5 §19).
 *
 * Reserved rows are created only at the V6 checkout boundary — validation and
 * cart-entry previews never write here (§39). Rows transition under SELECT
 * ... FOR UPDATE locks inside the redemption transaction; Expired is derived
 * when expires_at passes while still Reserved (a supporting sweeper job may
 * materialize it, but correctness never depends on the job).
 */
enum CouponReservationStatus: string
{
    case Reserved = 'reserved';
    case Consumed = 'consumed';
    case Released = 'released';
    case Expired = 'expired';

    /** A reservation that still occupies one of the coupon's uses. */
    public function holdsUsage(): bool
    {
        return $this === self::Reserved;
    }

    public function label(): string
    {
        return __('promotions.reservation_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
