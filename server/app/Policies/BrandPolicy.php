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

    /**
     * BUG-002: each lifecycle verb is its own policy point so the controller can
     * authorise the exact action taken. All remain gated on the `brands`
     * capability (no RBAC-matrix change); the state constraints live in the action.
     */
    public function publish(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }

    public function archive(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }

    public function restore(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }

    /**
     * Permanent deletion is the destructive path — gated on the same capability but
     * kept as a distinct ability so it is never reached through a generic update.
     * The brand's referenced-by-products guard lives in ManageBrandLifecycle::purge.
     */
    public function forceDelete(User $actor, Brand $brand): bool
    {
        return $actor->canPermission('brands');
    }
}
