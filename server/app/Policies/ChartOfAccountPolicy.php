<?php

namespace App\Policies;

use App\Models\ChartOfAccount;
use App\Models\User;

/**
 * Chart-of-accounts administration (Backend V8 §08 / §61).
 *
 * The chart defines what every posting touches, so it is admin-only via the
 * dedicated `finance` capability (deny-by-default). Deletion is governed here but
 * is additionally blocked by the restrict FK once an account has postings (§08).
 */
final class ChartOfAccountPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, ChartOfAccount $account): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function update(User $actor, ChartOfAccount $account): bool
    {
        // System accounts stay editable (mapping/labels) but are never deletable.
        return $actor->canPermission('finance');
    }

    public function delete(User $actor, ChartOfAccount $account): bool
    {
        return $actor->canPermission('finance') && ! $account->is_system;
    }
}
