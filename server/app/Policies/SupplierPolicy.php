<?php

namespace App\Policies;

use App\Models\Supplier;
use App\Models\User;

/**
 * Supplier master-data administration (V4 §14 / §24). Gated by the reused V2
 * `suppliers` permission. Deletion is history-guarded inside DeleteSupplier
 * (suppliers with purchase orders or product mappings must stay as records), and
 * negotiated costs are confidential: cost-bearing fields on supplier products
 * additionally require `products.costPrice` (§24).
 */
final class SupplierPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('suppliers');
    }

    public function view(User $actor, Supplier $supplier): bool
    {
        return $actor->canPermission('suppliers');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('suppliers');
    }

    /** Also covers contact upserts via UpsertSupplier payload. */
    public function update(User $actor, Supplier $supplier): bool
    {
        return $actor->canPermission('suppliers');
    }

    /** Guarded by DeleteSupplier: rejected once POs or product mappings exist. */
    public function delete(User $actor, Supplier $supplier): bool
    {
        return $actor->canPermission('suppliers');
    }
}
