<?php

namespace App\Policies;

use App\Models\CustomerFollowup;
use App\Models\CustomerNote;
use App\Models\CustomerProfile;
use App\Models\CustomerTag;
use App\Models\User;

/**
 * V8.3 §3 — CRM surface policy. Staff with the `customers` permission have
 * read/write access to notes/tags/followups. Only the note author may edit or
 * delete their own note; admins with `customers.manage` may moderate.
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
     * The row is always passed as an instance: the note-author rule and the
     * system-tag rule below can only be decided against the row itself.
     */
    public function update(User $actor, CustomerNote|CustomerFollowup|CustomerTag|CustomerProfile $row): bool
    {
        if (! $actor->canPermission('customers')) {
            return false;
        }
        if ($row instanceof CustomerNote) {
            return (int) $row->author_id === (int) $actor->id || $actor->canPermission('customers.manage');
        }
        if ($row instanceof CustomerTag && $row->is_system) {
            return $actor->canPermission('customers.manage');
        }

        return true;
    }

    public function delete(User $actor, CustomerNote|CustomerFollowup|CustomerTag|CustomerProfile $row): bool
    {
        return $this->update($actor, $row);
    }

    public function complete(User $actor, CustomerFollowup $row): bool
    {
        return $actor->canPermission('customers')
            && ((int) $row->assigned_to === (int) $actor->id || $actor->canPermission('customers.manage'))
            && in_array($row->status, ['open', 'in_progress'], true);
    }
}
