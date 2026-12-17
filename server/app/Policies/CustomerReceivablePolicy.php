<?php

namespace App\Policies;

use App\Models\CustomerReceivable;
use App\Models\User;

/**
 * Customer receivable access (Backend V8.2 §05 / §35). Read is admin-only via the
 * `finance` capability. Receivables are system-derived from recognition and
 * settlement events — there is deliberately no create/update/delete ability here;
 * the amounts move only through authoritative domain operations and the journal.
 */
final class CustomerReceivablePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, CustomerReceivable $receivable): bool
    {
        return $actor->canPermission('finance');
    }
}
