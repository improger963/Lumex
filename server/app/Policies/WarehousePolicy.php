<?php

namespace App\Policies;

use App\Models\User;
use App\Models\Warehouse;

/**
 * Warehouse administration (V4 §12 / §24). Every capability is gated by the
 * reused V2 `inventory` permission — no new identifiers were introduced.
 * Standard deactivation is via PATCH; `delete` exists only for the guarded
 * DeleteWarehouse action (empty warehouses), which enforces referential safety.
 */
final class WarehousePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, Warehouse $warehouse): bool
    {
        return $actor->canPermission('inventory');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Also covers PATCH (rename, contact, deactivate/activate, default flag). */
    public function update(User $actor, Warehouse $warehouse): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Guarded by DeleteWarehouse: only empty, non-default warehouses are removed. */
    public function delete(User $actor, Warehouse $warehouse): bool
    {
        return $actor->canPermission('inventory');
    }
}
