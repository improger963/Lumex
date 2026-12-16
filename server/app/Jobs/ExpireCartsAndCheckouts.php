<?php

namespace App\Jobs;

use App\Actions\Order\ExpireDueCartsAndCheckouts;

/**
 * Scheduled cart + checkout expiry sweep (Backend V6 §04/§11 bookkeeping).
 *
 * Queued and fired by the scheduler like the V4/V5 expiry sweeps. Purely
 * materialising statuses the engines already enforce lazily, so overlapping or
 * retried runs are harmless.
 */
final class ExpireCartsAndCheckouts extends DomainJob
{
    public int $timeout = 120;

    public function __construct()
    {
        // onQueue() rather than a typed $queue redeclaration — the Queueable
        // trait keeps the property untyped.
        $this->onQueue('default');
    }

    public function handle(ExpireDueCartsAndCheckouts $expire): void
    {
        $expire->handle();
    }
}
