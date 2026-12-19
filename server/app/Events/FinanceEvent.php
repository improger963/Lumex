<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Finance / accounting domain event (Backend V8 §66 / §68).
 *
 * One dispatch = one append-only audit row (RecordFinanceAudit) + one post-commit
 * Reverb envelope, mirroring CommerceEvent so the frontend invalidation contract
 * carries over unchanged. Financial amounts are CONFIDENTIAL: the envelope only
 * ever reaches the capability-gated `admin.commerce` channel (audit F09 — the
 * `finance` capability is admin-only), and the hint carries ids / status
 * tokens — never balances, bank references or customer PII (§68).
 */
final class FinanceEvent extends DomainEvent implements ShouldBroadcast
{
    use Concerns\RealtimeEnvelope;

    /**
     * @param  list<string>  $entityIds
     * @param  array<string, mixed>  $hint
     * @param  array<string, mixed>  $auditMeta
     * @param  list<string>  $invalidates
     */
    public function __construct(
        public readonly AuditEvent $audit,
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly ?User $actor = null,
        public readonly string $targetType = 'journal_entry',
        public readonly ?string $targetId = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
        public readonly array $invalidates = [],
    ) {}

    /**
     * Financial postings are confidential — the capability-gated commerce
     * channel only (audit F09). There is deliberately no public or
     * per-customer broadcast (§68).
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
