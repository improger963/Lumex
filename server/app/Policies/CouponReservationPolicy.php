<?php

namespace App\Policies;

use App\Models\CouponReservation;
use App\Models\User;

/**
 * Coupon-reservation (checkout hold) access (Backend V5 §19 / §39).
 *
 * A hold is bound to the shopper who created it; only that shopper (matched on
 * user_id) or staff may read it. Consuming/releasing a hold is not done through
 * the HTTP surface in V5 — order placement lands in V6 — so no write ability is
 * exposed here; the transactional action owns those state transitions.
 */
final class CouponReservationPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->isStaff();
    }

    public function view(User $actor, CouponReservation $reservation): bool
    {
        return $actor->isStaff()
            || ($reservation->user_id !== null && $reservation->user_id === $actor->id);
    }
}
