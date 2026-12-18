<?php

namespace App\Events;

use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Notification-center domain event (V9 §3).
 *
 * Carries one already-created in-app notification to the people who can see it.
 * The recipient's own private topic (`customer.{id}`) is the delivery path for a
 * signed-in customer; staff-facing notices additionally ride `admin`, because the
 * admin badge counts them.
 *
 * A recipient with NO server-side session — a guest whose notification was claimed
 * by email or visitor id — has no channel to be pushed on: Reverb authorizes private
 * channels against an authenticated user, and inventing a guest identity to work
 * around that would be a weaker auth surface, not a stronger one. Those notifications
 * are still durable and are returned by the next bell fetch; this event is an
 * optimization, never the record of delivery (that is OutboxMessage, §3). The guest's
 * own claim keys ride inside `payload.notification`, so nothing else is needed here.
 *
 * `$audit` is deliberately absent: an order confirmation the customer triggered is not a
 * staff action, and the attributable half of a notification (did it actually leave the
 * building) is audited by Outbox against its own row. A bell entry therefore produces one
 * broadcast and no audit noise.
 */
final class NotificationEvent extends DomainEvent implements ShouldBroadcast
{
    /** @param array<string, mixed> $payload NotificationNewEvent['payload'] */
    public function __construct(
        public readonly array $payload,
        public readonly ?int $recipientUserId = null,
        public readonly bool $forAdmin = false,
        public readonly ?User $actor = null,
    ) {}

    /**
     * There is nothing to broadcast when nobody can receive it: a guest notice with
     * no staff audience has no authorized channel, and emitting an envelope to zero
     * channels only makes the queue do useless work.
     *
     * @return array<int, Channel|PrivateChannel>
     */
    public function broadcastOn(): array
    {
        $channels = [];

        if ($this->recipientUserId !== null) {
            $channels[] = new PrivateChannel('customer.'.$this->recipientUserId);
        }

        if ($this->forAdmin) {
            $channels[] = new PrivateChannel('admin');
        }

        return $channels;
    }

    public function broadcastAs(): string
    {
        return 'notification.new';
    }

    /**
     * `topic` follows the audience: the recipient's own `customer:<id>` topic when the
     * recipient has a session, otherwise `admin`. A guest recipient (visitor id or
     * email only) is covered by the admin case, since a guest-owned bell change is
     * surfaced to staff, and the guest itself refetches on next open.
     *
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        $topic = $this->recipientUserId !== null
            ? 'customer:'.$this->recipientUserId
            : 'admin';

        return [
            'id' => (string) Str::uuid(),
            'type' => 'notification.new',
            'topic' => $topic,
            'ts' => (int) Carbon::now()->format('v'),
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
