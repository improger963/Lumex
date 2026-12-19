<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * Engagement + settings domain event (real-backend parity tranche).
 *
 * One dispatch = one append-only audit row (RecordEngagementAudit) + one
 * post-commit Reverb envelope, mirroring CatalogEvent so the frontend's existing
 * invalidation contract carries over unchanged.
 *
 * Channel choice follows the sensitivity of the write, not the actor:
 *   - a shopper-visible change (an approved review, store settings) rides the open
 *     `public` channel, and `$hint` therefore carries opaque ids/tokens only —
 *     never reviewer identity, contact details or cost inputs;
 *   - queue traffic (new callback, pending review, newsletter opt-in, a back-in-stock
 *     registration) is confined to the authorized private `admin` channel, because
 *     the payload names a person.
 *
 * A write that both queues and storefronts care about (review approval) is two
 * dispatches on purpose — the client routes by `topic`, so one envelope cannot
 * reach both audiences. Only the audit-bearing half carries `$audit`, so a single
 * mutation still produces exactly one audit row.
 */
final class EngagementEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  list<string>  $entityIds
     * @param  array<string, mixed>  $hint  public-safe realtime hint
     * @param  list<string>  $changedFields
     * @param  array<string, mixed>  $auditMeta  redacted metadata for the audit row
     */
    public function __construct(
        public readonly ?AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'settings',
        public readonly ?string $targetId = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly bool $adminOnly = true,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
    ) {}

    /** @return array<int, Channel|PrivateChannel> */
    public function broadcastOn(): array
    {
        return $this->adminOnly
            ? [new PrivateChannel('admin')]
            : [new Channel('public')];
    }
}
