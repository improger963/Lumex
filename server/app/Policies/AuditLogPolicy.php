<?php

namespace App\Policies;

use App\Models\AuditLog;
use App\Models\User;

/**
 * Audit trail (identity §16): read-only for actors with `audit`, never
 * modifiable through Eloquent (see App\Models\AuditLog::booted).
 */
final class AuditLogPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('audit');
    }

    public function view(User $actor, AuditLog $log): bool
    {
        return $actor->canPermission('audit');
    }

    public function create(User $actor): bool
    {
        return false;
    }

    public function update(User $actor, AuditLog $log): bool
    {
        return false;
    }

    public function delete(User $actor, AuditLog $log): bool
    {
        return false;
    }
}
