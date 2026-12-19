<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Customer-facing projection of a commerce mutation (audit F10).
 *
 * CommerceEvent carries the STAFF projection — internal amounts, RMA costs and
 * execution metadata — on the capability-gated `admin.commerce` channel. The
 * owning customer must never receive that envelope: an order refund's
 * `cost_minor` is the store's acquisition economics, not the customer's data.
 * This event is the separate projection: broadcast-only (no audit listener is
 * registered for it, so it writes no audit row — the staff event owns the
 * audit trail), delivered only to `customer.{id}`, and its hint is filtered
 * through an ALLOWLIST. A denylist would be brittle: any hint key added later
 * would leak by default, while an allowlist drops everything not explicitly
 * approved for customer eyes.
 *
 * The actor is rendered as `system` on purpose: a customer does not need to
 * know which staff member processed their refund.
 */
final class CustomerCommerceEvent extends DomainEvent implements ShouldBroadcast
{
    /**
     * Hint keys a customer may legitimately act on: the order the mutation
     * belongs to, the RMA they opened, and the resulting status token.
     */
    private const CUSTOMER_SAFE_HINT_KEYS = ['orderId', 'rma', 'status'];

    /**
     * @param  string  $broadcastType  the same dotted realtime type as the staff
     *                                 event, so client invalidation is type-driven
     *                                 and needs no new branch
     * @param  int  $customerUserId  the owning customer's user id
     * @param  array<string, mixed>  $hint  the STAFF hint; projected through the
     *                                      allowlist before it leaves this process
     */
    public function __construct(
        public readonly string $broadcastType,
        public readonly int $customerUserId,
        public readonly array $hint = [],
    ) {}

    /** @return array<int, PrivateChannel> */
    public function broadcastOn(): array
    {
        return [new PrivateChannel('customer.'.$this->customerUserId)];
    }

    public function broadcastAs(): string
    {
        return $this->broadcastType;
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        $projected = array_intersect_key($this->hint, array_flip(self::CUSTOMER_SAFE_HINT_KEYS));

        return [
            'id' => (string) Str::uuid(),
            'type' => $this->broadcastType,
            'topic' => 'customer:'.$this->customerUserId,
            'ts' => (int) Carbon::now()->format('v'),
            'actor' => [
                'id' => 'system',
                'role' => 'system',
                'name' => null,
            ],
            'seq' => 0,
            'hint' => $projected,
        ];
    }
}
