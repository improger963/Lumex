<?php

namespace App\Policies;

use App\Models\User;
use App\Models\VolumePriceTier;

/**
 * Volume price tiers (Backend V5 §11 / §29 / §32).
 *
 * A tier is a child row of a price list, so its administration rides the parent
 * list's `priceLists` capability rather than a separate grant.
 */
final class VolumePriceTierPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function view(User $actor, VolumePriceTier $tier): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function update(User $actor, VolumePriceTier $tier): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function delete(User $actor, VolumePriceTier $tier): bool
    {
        return $actor->canPermission('priceLists');
    }
}
