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
 * Payments / delivery / returns domain event (Backend V7 §14 / §23 / §35).
 *
 * One dispatch = one audit row (RecordCommerceAudit) + one post-commit Reverb
 * envelope, mirroring OrderEvent so the frontend invalidation contracts carry
 * over unchanged. Money and RMA data are CONFIDENTIAL: they never ride the
 * public channel. The envelope reaches the private `admin` topic and — when the
 * entity is customer-owned — the owner's `customer.{id}` topic.
 *
 * The `hint` carries ids / status tokens ONLY — never bank references, evidence
 * paths, card data or customer PII.
 */
final class CommerceEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  AuditEvent  $audit  audit-log token
     * @param  string  $broadcastType  dotted realtime type, e.g. "payment.captured"
     * @param  list<string>  $entityIds  affected entity ids (stringified)
     * @param  int|null  $customerUserId  owner for the private customer channel
     * @param  array<string, mixed>  $hint  public-safe realtime hint (ids/status only)
     * @param  list<string>  $invalidates  cache families affected
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'payment_intent',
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
     * Commerce entities are always confidential: admin topic + (if owned) the
     * customer's private topic. There is intentionally no public broadcast.
     *
     * @return array<int, Channel|PrivateChannel>
     */
    public function broadcastOn(): array
    {
        $channels = [new PrivateChannel('admin')];

        if ($this->customerUserId !== null) {
            $channels[] = new PrivateChannel('customer.'.$this->customerUserId);
        }

        return $channels;
    }

    /**
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => $this->customerUserId !== null ? 'customer:'.$this->customerUserId : 'admin',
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
