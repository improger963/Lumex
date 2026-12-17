<?php

namespace App\Policies;

use App\Models\FinancialJournalEntry;
use App\Models\User;

/**
 * Journal entry access (Backend V8 §09 / §61). Read is admin-only via `finance`.
 * Entries are immutable — there is intentionally no update/delete ability. A
 * reversal is a distinct authorized action that writes a compensating entry.
 */
final class FinancialJournalEntryPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, FinancialJournalEntry $entry): bool
    {
        return $actor->canPermission('finance');
    }

    /** Operator-authored manual posting is allowed; edits/deletes are not (§32). */
    public function create(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function reverse(User $actor, FinancialJournalEntry $entry): bool
    {
        return $actor->canPermission('finance');
    }
}
