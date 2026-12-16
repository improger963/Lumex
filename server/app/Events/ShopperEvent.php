<?php

namespace App\Events;

use App\Models\User;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Cart / checkout realtime signal (Backend V6 §39 "Cart updated",
 * "Checkout updated").
 *
 * Unlike OrderEvent this is BROADCAST-ONLY: cart and checkout churn is high and
 * is not itself an auditable financial act, so nothing here writes the audit
 * trail. It extends DomainEvent so the broadcast fires only AFTER the enclosing
 * commit (§39), and reaches ONLY the owner's private `customer.{id}` topic — a
 * guest cart or session has no authorized channel, so the controller skips the
 * dispatch for anonymous shoppers (§39 "use authorized private channels").
 *
 * The hint carries opaque ids/status only (cart id, checkout uuid, a reason
 * token). It never includes line prices, totals, coupon bodies, addresses or any
 * customer PII.
 */
final class ShopperEvent extends DomainEvent implements ShouldBroadcast
{
    /**
     * @param  string  $broadcastType  "cart.updated" | "checkout.updated"
     * @param  list<string>  $entityIds  affected cart/checkout ids (stringified)
     * @param  array<string, mixed>  $hint  public-safe realtime hint (ids/status only)
     */
    public function __construct(
        public readonly string $broadcastType,
        public readonly array $entityIds,
        public readonly int $customerUserId,
        public readonly ?User $actor = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
    ) {}

    /** Private channel only — the owner's own topic (§39). */
    public function broadcastOn(): array
    {
        return [new PrivateChannel('customer.'.$this->customerUserId)];
    }

    public function broadcastAs(): string
    {
        return $this->broadcastType;
    }

    /**
     * Frontend realtime envelope (mirrors RealtimeEnvelope but pinned to the
     * shopper's own topic) so the client router fans to the right invalidation set.
     *
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => 'customer:'.$this->customerUserId,
            'ts' => (int) (Carbon::now()->format('v')),
            'actor' => [
                'id' => $this->actor?->id !== null ? (string) $this->actor->id : 'system',
                'role' => $this->actor?->primaryRole() ?? 'system',
                'name' => $this->actor?->name,
            ],
            'seq' => 0,
            'version' => null,
            'entityIds' => $this->entityIds,
            'changedFields' => $this->changedFields,
            'hint' => $this->hint,
        ];
    }
}
