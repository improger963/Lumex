<?php

namespace App\Policies;

use App\Models\Coupon;
use App\Models\User;

/**
 * Coupon administration (Backend V5 §18–§19 / §29 / §32).
 *
 * Coupons are a commercial weapon, so every write requires the dedicated
 * `coupons` capability (a manager grant). Redemption/reservation are NOT gated
 * here — those run through the transactional checkout-boundary action and are
 * authorised per authenticated shopper (§19/§39). Reading the list is the same
 * grant; nothing leaks usage counters that a holder should not see.
 */
final class CouponPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('coupons');
    }

    public function view(User $actor, Coupon $coupon): bool
    {
        return $actor->canPermission('coupons');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('coupons');
    }

    public function update(User $actor, Coupon $coupon): bool
    {
        return $actor->canPermission('coupons');
    }

    public function delete(User $actor, Coupon $coupon): bool
    {
        return $actor->canPermission('coupons');
    }
}
