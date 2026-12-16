<?php

namespace App\Support;

use Illuminate\Contracts\Cache\Repository as CacheStore;

/**
 * Cart / checkout / order cache manager (Backend V6 §38).
 *
 * Mirrors PricingCache's family-counter approach but is PRIVATE and identity-
 * segmented: a customer's live cart summary and order summaries are keyed to
 * their own user id (or guest token) so one shopper's contents can never surface
 * through another's entry (§38 "never share customer-specific cart or order
 * records through public caches"). Admin order lists and status counters sit in
 * their own staff families.
 *
 * MySQL remains authoritative for every placement decision — the cart engine and
 * checkout never read a cached total to charge (§38 "do not rely on cached values
 * for final order placement"); these entries only speed up repeated read
 * rendering and counters. Safe to no-op when Redis is unavailable.
 */
final class OrderCache
{
    public const FAMILY_CART = 'cart';

    public const FAMILY_ORDER = 'order';

    public const FAMILY_ADMIN_ORDER = 'admin_order';

    public const FAMILY_STATUS_COUNT = 'status_count';

    private const FAMILIES = [
        self::FAMILY_CART,
        self::FAMILY_ORDER,
        self::FAMILY_ADMIN_ORDER,
        self::FAMILY_STATUS_COUNT,
    ];

    public function __construct(private readonly CacheStore $cache) {}

    /** Private identity segment — every cart/order read is scoped to its owner. */
    public function ownerSegment(?int $userId, ?string $guestToken): string
    {
        return $userId !== null ? 'u'.$userId : 'g'.substr(hash('sha256', (string) $guestToken), 0, 16);
    }

    /**
     * @template T
     *
     * @param  \Closure(): T  $resolver
     * @return T
     */
    public function remember(string $family, string $key, int $ttl, \Closure $resolver): mixed
    {
        return $this->cache->remember($this->key($family, $key), $ttl, $resolver);
    }

    /** Bust one owner's cart summary the moment it changes (§38). */
    public function forgetCart(string $segment): void
    {
        $this->cache->forget($this->key(self::FAMILY_CART, $segment));
    }

    /** Advance staff-facing order list + status-counter families after a write. */
    public function bustAdminOrderViews(): void
    {
        $this->cache->increment('lumex-order:v:'.self::FAMILY_ADMIN_ORDER);
        $this->cache->increment('lumex-order:v:'.self::FAMILY_STATUS_COUNT);
    }

    /**
     * Advance the customer order-history family after any order write. Keys stay
     * owner-segmented (one shopper never reads another's list, §38); the shared
     * version simply lets a placement/status change reach the owner on next read.
     */
    public function bustCustomerOrderViews(): void
    {
        $this->cache->increment('lumex-order:v:'.self::FAMILY_ORDER);
    }

    public function ttl(string $family): int
    {
        return match ($family) {
            self::FAMILY_CART => (int) config('lumex.orders.cache.cart_ttl', 60),
            self::FAMILY_STATUS_COUNT => (int) config('lumex.orders.cache.status_ttl', 30),
            default => (int) config('lumex.orders.cache.order_ttl', 120),
        };
    }

    private function key(string $family, string $key): string
    {
        if (! in_array($family, self::FAMILIES, true)) {
            throw new \InvalidArgumentException("Unknown order cache family: {$family}");
        }

        $version = (int) ($this->cache->get("lumex-order:v:$family") ?? 0);

        return "lumex-order:$family:v$version:$key";
    }
}
