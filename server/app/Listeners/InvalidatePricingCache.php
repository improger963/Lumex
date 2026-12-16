<?php

namespace App\Listeners;

use App\Events\PricingEvent;
use App\Support\PricingCache;

/**
 * Busts the commercial caches after a pricing write (Backend V5 §34).
 *
 * Runs on the post-commit PricingEvent — never inside the transaction — so a
 * half-applied change can never leave a cached price pointing at it. Because the
 * price keys also embed the authoritative MySQL pricing revision (which every
 * write bumps), this listener is a targeted second line: it advances the family
 * counters named in the event's `invalidates` hint (plus the price family, which
 * is always affected). O(1) counter increments, no SCAN, and safe if Redis is
 * briefly unavailable (the next write simply re-prices).
 */
final class InvalidatePricingCache
{
    public function __construct(private readonly PricingCache $cache) {}

    public function handle(PricingEvent $event): void
    {
        $this->cache->applyInvalidation($event->invalidates);
    }
}
