<?php

namespace App\Policies;

use App\Models\Refund;
use App\Models\User;

/**
 * Refund obligation access (Backend V7 §38-§40). A refund is an OBLIGATION:
 * viewing is operational, but approving or executing money movement requires
 * the dedicated admin-only `returns.refund` grant (§40). Manual cash/bank and
 * provider refunds share the same gate — execution is always explicit.
 *
 * Deny-by-default: an unauthenticated principal gets nothing.
 */
final class RefundPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('payments') || $actor->canPermission('returns.refund');
    }

    public function view(User $actor, Refund $refund): bool
    {
        return $refund->order?->user_id === $actor->id
            || $actor->canPermission('payments')
            || $actor->canPermission('returns.refund');
    }

    /** Approval moves the obligation to pending_execution — never money (§39). */
    public function approve(User $actor, Refund $refund): bool
    {
        return $actor->canPermission('returns.refund');
    }

    /** Execution requires explicit confirmation and a ledger entry (§40). */
    public function execute(User $actor, Refund $refund): bool
    {
        return $actor->canPermission('returns.refund');
    }

    /** Cancellation is allowed only before execution (§39). */
    public function cancel(User $actor, Refund $refund): bool
    {
        return $actor->canPermission('returns.refund');
    }
}
