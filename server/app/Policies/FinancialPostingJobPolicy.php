<?php

namespace App\Policies;

use App\Models\FinancialPostingJob;
use App\Models\User;

/**
 * Posting-outbox visibility (Backend V8.2 §42). The durable posting intents are
 * operational finance telemetry, so read access is admin-only behind the same
 * `finance` capability that gates the journal. The outbox is system-written:
 * there is deliberately no create/update/delete ability — an operator can only
 * observe pending postings and let the sweep resolve them.
 */
final class FinancialPostingJobPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('finance');
    }

    public function view(User $actor, FinancialPostingJob $job): bool
    {
        return $actor->canPermission('finance');
    }
}
