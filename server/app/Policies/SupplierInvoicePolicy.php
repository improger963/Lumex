<?php

namespace App\Policies;

use App\Models\SupplierInvoice;
use App\Models\User;

/**
 * V8.2.3 §24 — Supplier invoice authorization.
 *
 * Deny-by-default. All operations require the `finance` capability.
 * Recognition requires an additional explicit gate.
 */
final class SupplierInvoicePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, SupplierInvoice $invoice): bool
    {
        return $actor->canPermission('finance');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function approve(User $actor, SupplierInvoice $invoice): bool
    {
        return $actor->canPermission('finance');
    }

    public function recognize(User $actor, SupplierInvoice $invoice): bool
    {
        return $actor->canPermission('finance');
    }

    public function cancel(User $actor, SupplierInvoice $invoice): bool
    {
        return $actor->canPermission('finance');
    }
}
