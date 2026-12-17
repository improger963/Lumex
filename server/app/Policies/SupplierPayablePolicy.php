<?php

namespace App\Policies;

use App\Models\SupplierPayable;
use App\Models\User;

final class SupplierPayablePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, SupplierPayable $payable): bool
    {
        return $actor->canPermission('finance');
    }
}
