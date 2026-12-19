<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Order / cart / checkout domain event (Backend V6 §35 / §39).
 *
 * One dispatch = one audit row (RecordOrderAudit) + one post-commit Reverb
 * envelope, mirroring PricingEvent so the frontend invalidation contracts carry
 * over unchanged. Orders are CONFIDENTIAL: they never ride the public channel.
 * The envelope reaches the capability-gated `admin.commerce` channel (audit
 * F09 — staff operations, status counters) and — when the order is
 * customer-owned — the owner's `customer.{id}` topic (a customer with the
 * `customers` capability can also read it, §39).
 *
 * The `hint` carries order id / number / status tokens ONLY — never cost,
 * customer PII, addresses, coupon bodies or payment metadata.
 */
final class OrderEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  AuditEvent  $audit  audit-log token
     * @param  string  $broadcastType  dotted realtime type, e.g. "order.placed"
     * @param  list<string>  $entityIds  affected order ids (stringified)
     * @param  int|null  $customerUserId  owner for the private customer channel (§39)
     * @param  array<string, mixed>  $hint  public-safe realtime hint (ids/status only)
     * @param  list<string>  $invalidates  order/cart cache families affected (§38)
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'order',
        public readonly ?string $targetId = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
        public readonly ?int $customerUserId = null,
        public readonly array $invalidates = [],
    ) {}

    /**
     * Orders are always confidential: the capability-gated staff channel +
     * (if owned) the customer's private topic. There is intentionally no
     * public broadcast (§39).
     *
     * @return array<int, Channel|PrivateChannel>
     */
    public function broadcastOn(): array
    {
        $channels = [new PrivateChannel('admin.commerce')];

        if ($this->customerUserId !== null) {
            $channels[] = new PrivateChannel('customer.'.$this->customerUserId);
        }

        return $channels;
    }

    /**
     * Orders are confidential, so the topic is always private: the owner's
     * `customer:{id}` when known, otherwise the staff commerce topic.
     * Overrides the trait's public/admin default so the client router fans to
     * the right invalidation set (§39).
     *
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => $this->customerUserId !== null ? 'customer:'.$this->customerUserId : 'admin.commerce',
            'ts' => (int) (Carbon::now()->format('v')),
            'actor' => [
                'id' => $this->actor?->id !== null ? (string) $this->actor->id : 'system',
                'role' => $this->actor?->primaryRole() ?? 'system',
                'name' => $this->actor?->name,
            ],
            'seq' => 0,
            'version' => $this->version,
            'entityIds' => $this->entityIds,
            'changedFields' => $this->changedFields,
            'hint' => $this->hint,
        ];
    }
}
