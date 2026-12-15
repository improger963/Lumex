<?php

namespace App\Events;

use App\Events\Concerns\RealtimeEnvelope;
use App\Models\User;
use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * "Product availability changed" — the V4 §21 / §26 public signal.
 *
 * The storefront keeps its `stock.changed` contract: ONE event per logical
 * mutation batch on the open public channel, carrying ONLY the availability
 * token ('in_stock' | 'out_of_stock' | 'unknown'). 'unknown' is the
 * refetch-safe form used by multi-line operations — the client simply
 * refetches rather than trusting a speculative flag.
 *
 * Broadcast-only: the audit trail belongs to the business event that moved the
 * stock, so retries of an idempotent write can never double-log through here
 * (§26). No quantity, warehouse, reservation, supplier or cost data may ride
 * this event (§24).
 */
final class StockChangedEvent extends DomainEvent implements ShouldBroadcast
{
    use RealtimeEnvelope;

    public readonly string $broadcastType;

    public readonly array $hint;

    /** @var list<string> */
    public readonly array $changedFields;

    public readonly bool $adminOnly;

    public readonly ?int $version;

    /**
     * @param  list<string>  $entityIds  affected product ids (stringified)
     * @param  string  $availability  public-safe availability token
     */
    public function __construct(
        public readonly array $entityIds,
        string $availability,
        public readonly ?User $actor = null,
    ) {
        $this->broadcastType = 'stock.changed';
        $this->hint = ['availability' => $availability];
        $this->changedFields = ['stock'];
        $this->adminOnly = false;
        $this->version = null;
    }

    /** @return array<int, Channel|PrivateChannel> */
    public function broadcastOn(): array
    {
        return [new Channel('public')];
    }
}
