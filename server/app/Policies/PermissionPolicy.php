<?php

namespace App\Policies;

use App\Models\Permission;
use App\Models\User;

/**
 * Capability catalog is read-only (identity §08). Only callers who manage
 * roles or the user directory may enumerate it; nobody may create, modify or
 * delete a permission row via the API — the seeder owns the catalog.
 */
final class PermissionPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('roles') || $actor->canPermission('users');
    }

    public function view(User $actor, Permission $permission): bool
    {
        return $this->viewAny($actor);
    }

    public function create(User $actor): bool
    {
        return false;
    }

    public function update(User $actor, Permission $permission): bool
    {
        return false;
    }

    public function delete(User $actor, Permission $permission): bool
    {
        return false;
    }
}
