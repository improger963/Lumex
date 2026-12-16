<?php

namespace App\Jobs;

use App\Actions\Pricing\ExpireDueCouponReservations;

/**
 * Scheduled coupon-hold expiry sweep (Backend V5 §19).
 *
 * Queued and fired by the scheduler like ExpireInventoryReservations. Purely
 * bookkeeping — eligibility checks already treat lapsed holds as expired — so
 * overlapping or retried runs are harmless.
 */
final class ExpireCouponReservations extends DomainJob
{
    public int $timeout = 120;

    public function __construct()
    {
        // onQueue() rather than a typed $queue redeclaration — the Queueable
        // trait keeps the property untyped.
        $this->onQueue('default');
    }

    public function handle(ExpireDueCouponReservations $expire): void
    {
        $expire->handle();
    }
}
