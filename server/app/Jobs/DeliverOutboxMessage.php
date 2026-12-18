<?php

namespace App\Jobs;

use App\Models\OutboxMessage;
use App\Services\Communication\Outbox as OutboxService;

/**
 * Deliver one outbox row (V9 §3).
 *
 * The row itself is the queue: `outbox_messages` already carries the recipient, the
 * rendered copy, the attempt count and the backoff clock, so this job carries only a
 * uuid. It is dispatched on the after-commit path when a message is queued and again by
 * the scheduler if a row is still waiting — {@see OutboxService::deliver()} claims each
 * row atomically, so the duplicate hand-off is a no-op rather than a second email.
 *
 * `$tries = 1` on purpose. Queue-level retries would run against a row that has already
 * been re-leased, and two independent retry budgets on one message make the attempt
 * count in the admin outbox meaningless. One hand-off per attempt; the outbox decides
 * whether another attempt happens.
 */
final class DeliverOutboxMessage extends DomainJob
{
    public int $tries = 1;

    public int $timeout = 30;

    public function __construct(public readonly string $outboxUuid)
    {
        $this->onQueue('notifications');
    }

    public function handle(OutboxService $outbox): void
    {
        $message = OutboxMessage::query()->where('uuid', $this->outboxUuid)->first();

        if ($message === null) {
            return;
        }

        $outbox->deliver($message);
    }
}
