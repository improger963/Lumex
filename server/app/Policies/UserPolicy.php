<?php

namespace App\Policies;

use App\Models\User;

/**
 * Model-level authorization for user records (identity §09).
 *
 * Rules:
 *   - Everyone may view / update their own user (subject to their role's
 *     write access, enforced in the Action).
 *   - Anyone holding `users` may view the directory.
 *   - Anyone holding `users` may update others (subject to the
 *     LAST_ADMIN_PROTECTED guard in App\Actions\UpdateUser).
 *   - Suspending / archiving requires `users`.
 *   - Only callers with `roles` may change another user's role set.
 */
final class UserPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('users');
    }

    public function view(User $actor, User $target): bool
    {
        return $actor->is($target) || $actor->canPermission('users');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('users');
    }

    public function update(User $actor, User $target): bool
    {
        return $actor->is($target) || $actor->canPermission('users');
    }

    public function assignRoles(User $actor, User $target): bool
    {
        return $actor->canPermission('roles') && $actor->canPermission('users');
    }

    public function suspend(User $actor, User $target): bool
    {
        // Never allow a user to suspend themselves.
        return ! $actor->is($target) && $actor->canPermission('users');
    }

    public function revokeSessions(User $actor, User $target): bool
    {
        return $actor->is($target) || $actor->canPermission('users');
    }

    public function delete(User $actor, User $target): bool
    {
        // V2 keeps deletion disabled; the Admin frontend refuses the action
        // in backend mode (see adminUsersTransport.remove).
        return false;
    }
}
