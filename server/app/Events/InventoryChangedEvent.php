<?php

namespace App\Events;

use App\Events\Concerns\RealtimeEnvelope;
use App\Models\User;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;

/**
 * "Inventory changed" — the V4 §26 admin signal.
 *
 * Broadcast-only by design: it deliberately produces NO audit row, because the
 * business action that moved the stock (adjustment, transfer, receipt, count,
 * return, reservation) already recorded its own append-only entry. Emitting a
 * second CatalogEvent per write would duplicate the trail (§26 "prevent
 * duplicate logical event publication").
 *
 * Confined to the private admin channel and carries document references and
 * product ids only — never quantities, costs or supplier terms (§24 / §26).
 */
final class InventoryChangedEvent extends DomainEvent implements ShouldBroadcast
{
    use RealtimeEnvelope;

    public readonly bool $adminOnly;

    /**
     * @param  list<string>  $entityIds  affected product ids (stringified)
     * @param  array<string, mixed>  $hint  admin-safe document hint (type/id/number)
     * @param  list<string>  $changedFields  e.g. ['onHand'], ['reserved']
     */
    public function __construct(
        public readonly string $broadcastType,
        public readonly array $entityIds = [],
        public readonly ?User $actor = null,
        public readonly array $hint = [],
        public readonly array $changedFields = [],
        public readonly ?int $version = null,
    ) {
        $this->adminOnly = true;
    }

    /** @return array<int, PrivateChannel> */
    public function broadcastOn(): array
    {
        return [new PrivateChannel('admin')];
    }
}
