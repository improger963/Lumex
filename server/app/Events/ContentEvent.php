<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * CMS / media-library domain event (V9 §1, §2).
 *
 * One dispatch covers both duties used by every other domain here:
 *   1. Audit -- RecordContentAudit writes the append-only row.
 *   2. Realtime -- a `content.changed` envelope on the public channel, which the
 *      client router already maps onto the `contentChanged` invalidation domain
 *      (services/realtime/RealtimeClient.ts), so every open tab refetches the
 *      aggregate without a reload.
 *
 * Media mutations ride the same event type because the storefront resolves
 * media URLs out of the same aggregate; `targetType` keeps the audit trail
 * able to tell a document edit from an upload.
 *
 * The hint is deliberately public-safe: kind, key, status, version. Authored
 * copy is NOT included -- a draft would otherwise leak onto an open channel.
 */
final class ContentEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    public string $broadcastType = 'content.changed';

    /**
     * @param  AuditEvent  $audit  the audit-log event token
     * @param  list<string>  $entityIds  affected content keys / media ids
     * @param  array<string, mixed>  $hint  public-safe realtime hint
     * @param  list<string>  $changedFields
     * @param  array<string, mixed>  $auditMeta  redacted metadata for the audit row
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly ?string $targetId = null,
        public readonly string $targetType = 'content',
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly bool $adminOnly = false,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
    ) {}

    /**
     * Content is customer-facing, so a change is announced on the open channel.
     * Private documents (visibility=private media) never appear in the aggregate
     * and are flagged $adminOnly so nothing about them rides publicly.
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
