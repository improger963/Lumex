<?php

namespace App\Events\Concerns;

use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Shared realtime envelope for typed domain events (V3 §25 / V4 §26).
 *
 * The payload mirrors client/src/services/realtime/types.ts
 * (RealtimeEventBase + EntityHintMeta). Using classes MUST define
 * broadcastOn(). `hint` MUST be public-safe: cost prices, supplier ids and
 * private commercial metadata never ride public channels (§24 / §26).
 *
 * @property-read string $broadcastType dotted realtime event name
 * @property-read bool $adminOnly
 * @property-read list<string> $entityIds
 * @property-read array<string, mixed> $hint
 * @property-read list<string> $changedFields
 * @property-read int|null $version
 * @property-read User|null $actor
 */
trait RealtimeEnvelope
{
    public function broadcastAs(): string
    {
        return $this->broadcastType;
    }

    /**
     * Frontend realtime envelope. `topic` mirrors the channel name so the client
     * router can fan the event to the right query-key invalidation set.
     *
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => $this->adminOnly ? 'admin' : 'public',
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

    /** @return array<int, Channel|PrivateChannel> */
    abstract public function broadcastOn(): array;
}
