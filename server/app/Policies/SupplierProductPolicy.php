<?php

namespace App\Policies;

use App\Models\SupplierProduct;
use App\Models\User;

/**
 * Supplier↔product mappings (V4 §15 / §24). Upsert and list are supplier
 * master-data work under the reused `suppliers` permission. The negotiated
 * purchase price is a confidential cost field: `viewCost` mirrors the
 * products.costPrice gate used across the cost surface (§24).
 */
final class SupplierProductPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('suppliers');
    }

    public function view(User $actor, SupplierProduct $mapping): bool
    {
        return $actor->canPermission('suppliers');
    }

    /** Single upsert action covers create and update (UpsertSupplierProduct). */
    public function create(User $actor): bool
    {
        return $actor->canPermission('suppliers');
    }

    public function update(User $actor, SupplierProduct $mapping): bool
    {
        return $actor->canPermission('suppliers');
    }

    public function delete(User $actor, SupplierProduct $mapping): bool
    {
        return $actor->canPermission('suppliers');
    }

    /** Whether the caller may see the negotiated purchase price (§24). */
    public function viewCost(User $actor, SupplierProduct $mapping): bool
    {
        return $actor->canPermission('products.costPrice');
    }
}
