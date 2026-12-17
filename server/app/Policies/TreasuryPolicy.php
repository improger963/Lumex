<?php

namespace App\Policies;

use App\Models\FinancialCategory;
use App\Models\FinancialMovement;
use App\Models\FinancialTransfer;
use App\Models\User;

/**
 * V8.3 §2 — treasury policy. Deny-by-default; admin staff with the `finance`
 * permission have full write access. Non-finance roles cannot read movements.
 */
class TreasuryPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, FinancialMovement|FinancialTransfer|FinancialCategory $row): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function update(User $actor, FinancialMovement|FinancialTransfer|FinancialCategory $row): bool
    {
        return $actor->canPermission('finance');
    }

    public function void(User $actor, FinancialMovement $row): bool
    {
        return $actor->canPermission('finance') && $row->status === 'recorded';
    }

    public function post(User $actor, FinancialTransfer $row): bool
    {
        return $actor->canPermission('finance') && $row->status === 'pending';
    }

    public function cancel(User $actor, FinancialTransfer $row): bool
    {
        return $actor->canPermission('finance') && $row->status === 'pending';
    }
}
