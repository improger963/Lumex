<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * Catalog domain event (Backend V3 §25).
 *
 * Serves two duties from a single dispatch:
 *   1. Audit — RecordCatalogAudit turns it into an append-only audit_logs row
 *      (actor, target type/id, redacted metadata).
 *   2. Realtime — broadcasts a frontend-shaped envelope on the correct channel
 *      AFTER the surrounding transaction commits (DomainEvent::$afterCommit).
 *
 * The broadcast payload mirrors client/src/services/realtime/types.ts
 * (RealtimeEventBase + EntityHintMeta). `hint` MUST be public-safe: never put
 * cost prices, supplier ids or private commercial metadata into it (§07 / §25).
 * Admin-only changes (e.g. a cost-price edit) set $adminOnly so the event is
 * confined to the private admin channel; cost never rides in the hint anyway.
 */
final class CatalogEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  AuditEvent  $audit  the audit-log event token
     * @param  string  $broadcastType  dotted realtime type, e.g. "product.changed"
     * @param  list<string>  $entityIds  affected entity ids (stringified)
     * @param  array<string, mixed>  $hint  public-safe realtime hint
     * @param  list<string>  $changedFields
     * @param  array<string, mixed>  $auditMeta  redacted metadata for the audit row
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'product',
        public readonly ?string $targetId = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly bool $adminOnly = false,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
    ) {}

    /**
     * Public catalog changes go to the open `public` channel; anything flagged
     * admin-only is confined to the authorized private `admin` channel.
     *
     * @return array<int, Channel|PrivateChannel>
     */
    public function broadcastOn(): array
    {
        return $this->adminOnly
            ? [new PrivateChannel('admin')]
            : [new Channel('public')];
    }
}
