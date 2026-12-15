<?php

namespace App\Policies;

use App\Models\InventoryMovement;
use App\Models\User;

/**
 * Movement ledger access (V4 §10 / §24). The ledger is strictly append-only and
 * the admin surface is read-only: list and inspect under the reused `inventory`
 * permission. Corrections never mutate rows — they are created by business
 * actions (e.g. CancelTransfer) as compensating movements instead.
 */
final class InventoryMovementPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, InventoryMovement $movement): bool
    {
        return $actor->canPermission('inventory');
    }
}
