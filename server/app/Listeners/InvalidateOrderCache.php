<?php

namespace App\Listeners;

use App\Events\OrderEvent;
use App\Support\OrderCache;

/**
 * Busts order/cart caches after an order write (Backend V6 §38).
 *
 * Runs on the post-commit OrderEvent, never inside the transaction. Admin order
 * lists + status counters always move; the owning customer's cart summary is
 * dropped when a placement consumes it. O(1) counter increments, no SCAN, safe if
 * Redis is briefly down (the next read re-prices/re-renders from MySQL).
 */
final class InvalidateOrderCache
{
    public function __construct(private readonly OrderCache $cache) {}

    public function handle(OrderEvent $event): void
    {
        $this->cache->bustAdminOrderViews();

        if (str_starts_with($event->broadcastType, 'cart.')) {
            // A cart mutation drops only its owner's cached summary (§38).
            $this->cache->forgetCart($this->cache->ownerSegment($event->customerUserId, null));

            return;
        }

        // Any order write (placement/status/cancel/fulfil/amend) moves the shared
        // customer order-history family so the owner re-reads from MySQL next time.
        $this->cache->bustCustomerOrderViews();
    }
}
