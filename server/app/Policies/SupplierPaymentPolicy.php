<?php

namespace App\Policies;

use App\Models\SupplierPayment;
use App\Models\User;

final class SupplierPaymentPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, SupplierPayment $payment): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function confirm(User $actor, SupplierPayment $payment): bool
    {
        return $actor->canPermission('finance');
    }

    public function cancel(User $actor, SupplierPayment $payment): bool
    {
        return $actor->canPermission('finance');
    }
}
