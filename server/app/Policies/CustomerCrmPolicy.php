<?php

namespace App\Policies;

use App\Models\CustomerNote;
use App\Models\User;

/**
 * Phase 04 §2 — customer notes policy (the advanced CRM policy surface retired
 * with tags/follow-ups/classification). Staff with the `customers` permission
 * have read/write access to notes; only the note author may edit or delete
 * their own note, admins with `customers.manage` may moderate.
 */
class CustomerCrmPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('customers');
    }

    public function view(User $actor): bool
    {
        return $actor->canPermission('customers');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('customers');
    }

    /**
     * The row is always passed as an instance: the note-author rule below can
     * only be decided against the row itself.
     */
    public function update(User $actor, CustomerNote $row): bool
    {
        if (! $actor->canPermission('customers')) {
            return false;
        }

        return (int) $row->author_id === (int) $actor->id || $actor->canPermission('customers.manage');
    }

    public function delete(User $actor, CustomerNote $row): bool
    {
        return $this->update($actor, $row);
    }
}
