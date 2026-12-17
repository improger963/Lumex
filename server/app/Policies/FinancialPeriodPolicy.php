<?php

namespace App\Policies;

use App\Models\FinancialPeriod;
use App\Models\User;

/**
 * Financial-period administration (Backend V8 §34 / §61). Admin-only via
 * `finance`. Closing and reopening are separate authorized operations; period
 * history is preserved and never rewritten.
 */
final class FinancialPeriodPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, FinancialPeriod $period): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function update(User $actor, FinancialPeriod $period): bool
    {
        return $actor->canPermission('finance');
    }

    public function close(User $actor, FinancialPeriod $period): bool
    {
        return $actor->canPermission('finance');
    }

    public function reopen(User $actor, FinancialPeriod $period): bool
    {
        return $actor->canPermission('finance');
    }
}
