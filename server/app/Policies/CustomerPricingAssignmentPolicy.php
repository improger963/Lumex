<?php

namespace App\Policies;

use App\Models\CustomerPricingAssignment;
use App\Models\User;

/**
 * Per-customer pricing assignments (Backend V5 §09–§10 / §29 / §32).
 *
 * Binding a customer (or customer group) to a wholesale/VIP price list is
 * confidential commercial data, gated by the admin-only `customerPricing`
 * capability. A shopper may never read or write their own assignment — the
 * engine applies it transparently when they are authenticated.
 */
final class CustomerPricingAssignmentPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('customerPricing');
    }

    public function view(User $actor, CustomerPricingAssignment $assignment): bool
    {
        return $actor->canPermission('customerPricing');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('customerPricing');
    }

    public function revoke(User $actor, CustomerPricingAssignment $assignment): bool
    {
        return $actor->canPermission('customerPricing');
    }
}
