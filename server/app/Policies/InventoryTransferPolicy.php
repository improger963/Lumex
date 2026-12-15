<?php

namespace App\Policies;

use App\Models\InventoryTransfer;
use App\Models\User;

/**
 * Warehouse-to-warehouse transfers (V4 §12 / §24). Each lifecycle verb maps to
 * exactly one Action (CreateTransfer, ApproveTransfer, DispatchTransfer,
 * ReceiveTransfer, CancelTransfer); no generic status mutation exists, so each
 * ability is declared explicitly and gated by the reused `inventory` permission.
 * Lifecycle legality (draft→approved→dispatched→received/cancelled) is enforced
 * inside the actions; the policy answers only "may this actor attempt it".
 */
final class InventoryTransferPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, InventoryTransfer $transfer): bool
    {
        return $actor->canPermission('inventory');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function approve(User $actor, InventoryTransfer $transfer): bool
    {
        return $actor->canPermission('inventory');
    }

    public function dispatch(User $actor, InventoryTransfer $transfer): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Partial receipt allowed; over-receipt blocked by ReceiveTransfer. */
    public function receive(User $actor, InventoryTransfer $transfer): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Post-dispatch cancellation writes compensating movements (§12). */
    public function cancel(User $actor, InventoryTransfer $transfer): bool
    {
        return $actor->canPermission('inventory');
    }
}
