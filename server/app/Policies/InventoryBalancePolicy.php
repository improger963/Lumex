<?php

namespace App\Policies;

use App\Models\InventoryBalance;
use App\Models\User;

/**
 * Inventory balance visibility + adjustments (V4 §13 / §24). Reads require the
 * reused `inventory` permission. Avg cost on a balance row is confidential and
 * additionally gated by `products.costPrice` (viewCost), mirroring ProductPolicy
 * so a stock manager can see quantities without ever seeing valuation.
 */
final class InventoryBalancePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, InventoryBalance $balance): bool
    {
        return $actor->canPermission('inventory');
    }

    /**
     * Manual adjustment via POST /admin/inventory/adjustments (AdjustStock).
     * Capability-only: the balance row may not exist yet, so this is authorised
     * against the class, not an instance.
     */
    public function adjust(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Whether the caller may see avg_cost on the balance row (§24 cost gating). */
    public function viewCost(User $actor, InventoryBalance $balance): bool
    {
        return $actor->canPermission('products.costPrice');
    }
}
