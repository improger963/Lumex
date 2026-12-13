<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Base class for typed domain events.
 *
 * Conventions (see docs/backend/ARCHITECTURE.md):
 * - Events are dispatched and broadcast only AFTER the surrounding database
 *   transaction commits ($afterCommit + ShouldDispatchAfterCommit).
 * - Broadcastable events additionally implement ShouldBroadcast and define
 *   broadcastOn() / broadcastAs() with a stable dotted event name
 *   (e.g. "product.changed").
 * - Public events carry only public-safe hints (ids, slugs, stock flags);
 *   financial, customer and auth data never leaves private channels.
 * - Channel names mirror the frontend realtime topics: public, admin,
 *   customer.{id}, chat.{id} (client/src/services/realtime/types.ts).
 */
abstract class DomainEvent implements ShouldDispatchAfterCommit
{
    use Dispatchable;
    use InteractsWithSockets;
    use SerializesModels;

    /**
     * Queued listeners and the BroadcastEvent job of broadcasting
     * subclasses run only after the current transaction commits.
     */
    public bool $afterCommit = true;
}
