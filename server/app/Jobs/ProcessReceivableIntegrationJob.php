<?php

namespace App\Jobs;

use App\Services\Finance\Integration\ReceivableIntegrationQueue;

/**
 * Audit F35 — after-commit receivable integration resolution.
 *
 * Queued (Redis `finance` queue in production, sync in tests) and dispatched only
 * after the payment transaction commits. The queue is idempotent per payment
 * transaction and the booking + terminal status commit atomically, so retried or
 * overlapping runs never double-book the customer advance pool.
 */
final class ProcessReceivableIntegrationJob extends DomainJob
{
    public int $tries = 3;

    public function __construct(public readonly int $jobId)
    {
        $this->onQueue('finance');
    }

    public function handle(ReceivableIntegrationQueue $queue): void
    {
        $queue->process($this->jobId);
    }
}
