<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * Commercial domain event (Backend V5 §32 / §35).
 *
 * One dispatch = one audit row (RecordPricingAudit) + one post-commit Reverb
 * envelope (RealtimeEnvelope), mirroring CatalogEvent so the frontend
 * invalidation contracts carry over unchanged.
 *
 * Channel policy is stricter than the catalog because pricing is confidential
 * (§35): customer classifications, price-list contents, coupon definitions
 * and tax configuration NEVER ride the public channel — those actions emit
 * with adminOnly. The only public-safe types are the storefront surfaces:
 * "promotion.activated" / "promotion.expired" / "daily_offer.changed", and
 * even there the hint carries ids only — no private prices, no customer data.
 */
final class PricingEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  AuditEvent  $audit  the audit-log event token
     * @param  string  $broadcastType  dotted realtime type, e.g. "coupon.updated"
     * @param  list<string>  $entityIds  affected entity ids (stringified)
     * @param  array<string, mixed>  $hint  public-safe realtime hint
     * @param  list<string>  $changedFields
     * @param  array<string, mixed>  $auditMeta  metadata for the audit row (redacted again defensively)
     * @param  list<string>  $invalidates  pricing cache families affected (§34)
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'promotion',
        public readonly ?string $targetId = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly bool $adminOnly = true,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
        public readonly array $invalidates = [],
    ) {}

    /**
     * Confidential commercial changes stay on the private admin channel;
     * only explicitly public-safe broadcasts reach `public` (§35).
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
