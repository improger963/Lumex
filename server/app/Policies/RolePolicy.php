<?php

namespace App\Policies;

use App\Models\Role;
use App\Models\User;

/**
 * Role administration (identity §07). System roles are read-only unless the
 * actor also holds `roles` (which the seeder grants only to admin).
 */
final class RolePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('roles') || $actor->canPermission('users');
    }

    public function view(User $actor, Role $role): bool
    {
        return $actor->canPermission('roles');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('roles');
    }

    public function update(User $actor, Role $role): bool
    {
        // Editing system roles requires the `roles` permission; the Action
        // additionally refuses permission-set changes beyond the actor's own
        // capability set (see UpsertRole::assertGrantable).
        return $actor->canPermission('roles');
    }

    public function delete(User $actor, Role $role): bool
    {
        return ! $role->is_system && $actor->canPermission('roles');
    }
}
