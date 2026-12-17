<?php

namespace App\Policies;

use App\Models\PaymentIntent;
use App\Models\User;

/**
 * Payment intent access (Backend V7 §14/§15). Two audiences share one model:
 *
 *   • A CUSTOMER may view / initiate / attach evidence ONLY on their own linked
 *     order (order.user_id match). Money confirmation is NEVER customer work.
 *   • STAFF act through the `payments` grant (confirmation, reconciliation,
 *     ledger reads). Reconciliation oversight may also sit with `finance`.
 *
 * Deny-by-default: an unauthenticated principal gets nothing. Bank references
 * and evidence file paths are structurally absent from every projection.
 */
final class PaymentIntentPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('payments');
    }

    public function view(User $actor, PaymentIntent $intent): bool
    {
        return $intent->order?->user_id === $actor->id || $actor->canPermission('payments');
    }

    /** Explicit capture/collection confirmation is staff work (§08/§09). */
    public function confirm(User $actor, PaymentIntent $intent): bool
    {
        return $actor->canPermission('payments');
    }

    /** Reconciliation surfaces discrepancies to authorized staff (§16). */
    public function reconcile(User $actor, PaymentIntent $intent): bool
    {
        return $actor->canPermission('payments') || $actor->canPermission('finance');
    }

    /** Private evidence upload: the owning customer or staff (§09). */
    public function uploadEvidence(User $actor, PaymentIntent $intent): bool
    {
        return $intent->order?->user_id === $actor->id || $actor->canPermission('payments');
    }
}
