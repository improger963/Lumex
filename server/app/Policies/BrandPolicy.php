<?php

namespace App\Policies;

use App\Models\Brand;
use App\Models\User;

/**
 * Brand administration (V3 §06 / §15). Capability-gated only; the duplicate-
 * manufacturer guard lives in the UpsertBrand action (§06).
 */
final class BrandPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('brands');
    }

    public function view(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('brands');
    }

    public function update(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }

    public function delete(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }
}
