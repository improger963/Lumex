<?php

namespace App\Policies;

use App\Models\SupplierReturn;
use App\Models\User;

/**
 * Inventory-side supplier returns (V4 §18 / §24). Gated by the reused V2
 * `returns` permission — this is stock leaving a warehouse back to the supplier,
 * not the financial `returns.refund` surface (refunds are explicitly out of scope
 * for this phase: no automatic refund, payment, or accounting entry). Cancellation
 * simply reverses the issue movements and stays under the same grant.
 */
final class SupplierReturnPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('returns');
    }

    public function view(User $actor, SupplierReturn $return): bool
    {
        return $actor->canPermission('returns');
    }

    /** POST issue — creates authorized stock issue movements (§18). */
    public function create(User $actor): bool
    {
        return $actor->canPermission('returns');
    }

    /** Compensating receive-back; no financial side effects. */
    public function cancel(User $actor, SupplierReturn $return): bool
    {
        return $actor->canPermission('returns');
    }
}
