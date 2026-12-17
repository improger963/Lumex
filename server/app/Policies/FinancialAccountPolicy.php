<?php

namespace App\Policies;

use App\Models\FinancialAccount;
use App\Models\User;

/**
 * Settlement-account administration (Backend V8 §22 / §61). Admin-only via
 * `finance`. Confidential bank material is projected only to finance holders.
 */
final class FinancialAccountPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, FinancialAccount $account): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function update(User $actor, FinancialAccount $account): bool
    {
        return $actor->canPermission('finance');
    }

    public function delete(User $actor, FinancialAccount $account): bool
    {
        return $actor->canPermission('finance');
    }
}
