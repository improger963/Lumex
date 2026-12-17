<?php

namespace App\Jobs;

use App\Services\Finance\Integration\FinancialPostingCoordinator;

/**
 * Scheduled / after-commit posting resolution (V8.2 §04).
 *
 * Queued (Redis `finance` queue in production, sync in tests) and dispatched only
 * after the domain transaction commits. The coordinator is idempotent per source
 * event, so overlapping or retried runs never double-post — the FinanceEngine
 * posting receipt is the authoritative guard.
 */
final class ProcessFinancialPostingJob extends DomainJob
{
    public int $tries = 3;

    public function __construct(public readonly int $jobId)
    {
        $this->onQueue('finance');
    }

    public function handle(FinancialPostingCoordinator $coordinator): void
    {
        $coordinator->process($this->jobId);
    }
}
