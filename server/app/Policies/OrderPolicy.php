<?php

namespace App\Policies;

use App\Models\Order;
use App\Models\User;

/**
 * Order access (Backend V6 §29/§35/§36). Two distinct audiences share one model:
 *
 *   • A CUSTOMER may view / self-cancel / request an amendment ONLY on their own
 *     linked order (user_id match). Guest orders carry no user_id and are reached
 *     through the scoped guest-access-token check in the controller, never here —
 *     the token is presentation-scoped access, not authorization to list (§30).
 *   • STAFF act through the reused orders grants: `orders` (read + lifecycle +
 *     amend), `orders.fulfill` (physical issue) and `orders.documents` (invoice/
 *     paperwork). Cost/COGS is a SEPARATE confidential gate — `products.costPrice`
 *     — mirroring the V4 rule so a generic `orders` holder still cannot see margin.
 *
 * Deny-by-default: an unauthenticated principal gets nothing.
 */
final class OrderPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('orders');
    }

    public function view(User $actor, Order $order): bool
    {
        return $order->user_id === $actor->id || $actor->canPermission('orders');
    }

    /** Customer self-service amendment (non-commercial) or staff edit (§27). */
    public function amend(User $actor, Order $order): bool
    {
        return $order->user_id === $actor->id || $actor->canPermission('orders');
    }

    /** Self-cancel while still cancellable, or staff cancellation (§26). */
    public function cancel(User $actor, Order $order): bool
    {
        if ($order->user_id === $actor->id) {
            return $order->status->isCancellable();
        }

        return $actor->canPermission('orders');
    }

    /** Physical fulfillment is staff work behind the fulfill grant (§28). */
    public function fulfill(User $actor, Order $order): bool
    {
        return $actor->canPermission('orders.fulfill');
    }

    /** Lifecycle transitions (confirm/process/complete) are staff work (§21). */
    public function transition(User $actor, Order $order): bool
    {
        return $actor->canPermission('orders');
    }

    public function documents(User $actor, Order $order): bool
    {
        return $actor->canPermission('orders.documents');
    }

    /** Confidential commercial evidence — separate cost gate even for staff. */
    public function viewCost(User $actor, Order $order): bool
    {
        return $actor->canPermission('products.costPrice');
    }
}
