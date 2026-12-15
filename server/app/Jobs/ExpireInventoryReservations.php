<?php

namespace App\Jobs;

use App\Actions\Inventory\ExpireDueReservations;

/**
 * Scheduled reservation expiry sweep (V4 §10).
 *
 * Queued (Redis `default` queue in production, sync in tests) and fired by the
 * scheduler every five minutes. The underlying action is idempotent per
 * reservation, so overlapping or retried runs are harmless.
 */
final class ExpireInventoryReservations extends DomainJob
{
    public int $timeout = 120;

    public function __construct()
    {
        // onQueue() rather than a typed $queue redeclaration — the Queueable
        // trait keeps the property untyped.
        $this->onQueue('default');
    }

    public function handle(ExpireDueReservations $expire): void
    {
        $expire->handle();
    }
}
