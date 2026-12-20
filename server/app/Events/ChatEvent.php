<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Live-chat domain event (V9 §3).
 *
 * Two envelope shapes are produced for every thread mutation, and that duplication
 * is the point. The client routes realtime traffic by `topic` — a subscriber only
 * receives events published on a topic it has joined — and the chat UI needs two
 * different audiences:
 *
 *   topic `chat:<id>`    → the participants (visitor widget + the admin thread view),
 *                          carrying the full typed payload from ChatMessageEvent /
 *                          ChatReadEvent in client/src/services/realtime/types.ts.
 *   topic `admin.chats`  → the staff inbox (audit F09: capability-gated — only
 *                          staff holding `chats`/`inbox` may subscribe), so a
 *                          brand-new visitor message moves the row to the top of
 *                          the list and bumps the badge even when nobody has that
 *                          thread open.
 *
 * `payload` (not `hint`) is deliberate: chat and notification events carry typed
 * data, not invalidation hints (docs/REALTIME.md §35). Only the thread instance
 * carries `$audit`, so one mutation writes exactly one audit row.
 *
 * Nothing is broadcast on the public channel: a support transcript is between the
 * store and one customer, so the channel name is the thread's uuid and access is
 * authorized per subscriber in routes/channels.php.
 */
final class ChatEvent extends DomainEvent implements ShouldBroadcast
{
    /**
     * @param  string|null  $broadcastType  `chat.message`, `chat.read`, or null for an
     *                                      audit-only dispatch that must not reach any socket
     * @param  array<string, mixed>  $payload
     */
    public function __construct(
        public readonly ?string $broadcastType,
        public readonly string $conversationUuid,
        public readonly array $payload,
        public readonly bool $forAdminInbox = false,
        public readonly ?User $actor = null,
        public readonly ?AuditEvent $audit = null,
        public readonly ?string $targetId = null,
        public readonly array $changedFields = [],
        public readonly array $auditMeta = [],
        public readonly ?string $requestId = null,
    ) {}

    /** @return array<int, PrivateChannel> */
    public function broadcastOn(): array
    {
        if ($this->broadcastType === null) {
            return [];
        }

        return $this->forAdminInbox
            ? [new PrivateChannel('admin.chats')]
            : [new PrivateChannel('chat.'.$this->conversationUuid)];
    }

    /**
     * BroadcastEvent calls broadcastAs() before it looks at the channels, so an
     * audit-only event still has to answer with a string; it is simply never used.
     */
    public function broadcastAs(): string
    {
        return $this->broadcastType ?? 'chat.audit';
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => $this->forAdminInbox ? 'admin.chats' : 'chat:'.$this->conversationUuid,
            // BUG-009: epoch milliseconds, not `format('v')` — 'v' is the
            // microsecond field (0–999999), which no client reads as a timestamp.
            'ts' => (int) Carbon::now()->getTimestampMs(),
            'actor' => [
                'id' => $this->actor?->id !== null ? (string) $this->actor->id : 'system',
                'role' => $this->actor?->primaryRole() ?? 'system',
                'name' => $this->actor?->name,
            ],
            'seq' => 0,
            'payload' => $this->payload,
        ];
    }
}
