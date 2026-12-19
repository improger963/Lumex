<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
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
 * public channel, and since audit F10 they also never ride the customer's own
 * channel — the staff-facing projection is what this event carries, on the
 * capability-gated `admin.commerce` channel (audit F09). What the owning
 * customer sees is a separate, allowlisted projection: CustomerCommerceEvent.
 *
 * The `hint` is the STAFF projection: it may carry internal amounts and
 * status tokens, but never bank references, evidence paths or card data.
 *
 * `customerUserId` is deliberately NOT a broadcast property: the audit row
 * needs to name the customer the mutation touched, but that id never leaves
 * the server on this envelope (audit F10).
 */
final class CommerceEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  AuditEvent  $audit  audit-log token
     * @param  string  $broadcastType  dotted realtime type, e.g. "payment.captured"
     * @param  list<string>  $entityIds  affected entity ids (stringified)
     * @param  array<string, mixed>  $hint  staff-facing realtime hint
     * @param  list<string>  $invalidates  cache families affected
     */
    public readonly ?int $customerUserId;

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
        public readonly array $invalidates = [],
        ?int $customerUserId = null,
    ) {
        $this->customerUserId = $customerUserId;
    }

    /**
     * Commerce entities are always confidential: the capability-gated staff
     * channel only (audit F09/F10). The customer's projection is a separate
     * event; there is intentionally no public broadcast.
     *
     * @return array<int, PrivateChannel>
     */
    public function broadcastOn(): array
    {
        return [new PrivateChannel('admin.commerce')];
    }

    /**
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => 'admin.commerce',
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
