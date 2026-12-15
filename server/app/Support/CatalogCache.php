<?php

namespace App\Support;

use Illuminate\Contracts\Cache\Repository as CacheStore;

/**
 * Public catalog cache manager (V3 §24).
 *
 * Only public-safe projections are cached (never cost prices — the caller must
 * not hand a cost-bearing payload to remember()). Keys are namespaced and
 * versioned: a bump of the relevant version counter invalidates an entire
 * family (all product lists, all filter panels) in O(1) without a SCAN, while
 * single-entity reads use deterministic per-id keys.
 *
 * Invalidation is called by Actions strictly AFTER the DB commit (the events
 * themselves are after-commit), so a stale publication state never gets cached.
 */
final class CatalogCache
{
    private const VERSION_KEY = [
        'product' => 'lumex-cat:v:product',
        'category' => 'lumex-cat:v:category',
        'brand' => 'lumex-cat:v:brand',
        'attribute' => 'lumex-cat:v:attribute',
        'filters' => 'lumex-cat:v:filters',
        'search' => 'lumex-cat:v:search',
        // V4 inventory read models (§25). Balances themselves are never cached
        // as truth — only derived availability and admin summaries with short
        // TTLs, invalidated after the committing movement.
        'availability' => 'lumex-cat:v:availability',
        'lowstock' => 'lumex-cat:v:lowstock',
        'warehouse' => 'lumex-cat:v:warehouse',
        'supplier' => 'lumex-cat:v:supplier',
        'purchase' => 'lumex-cat:v:purchase',
    ];

    public function __construct(private readonly CacheStore $cache) {}

    public function version(string $family): int
    {
        return (int) ($this->cache->get(self::VERSION_KEY[$family] ?? 'lumex-cat:v:product') ?? 0);
    }

    public function remember(string $family, string $key, int $ttl, \Closure $resolver): mixed
    {
        $full = "lumex-cat:{$family}:v{$this->version($family)}:{$key}";

        return $this->cache->remember($full, $ttl, $resolver);
    }

    /** Bump the family version so every derived list/search key misses at once. */
    public function forgetFamily(string $family): void
    {
        $this->cache->increment(self::VERSION_KEY[$family] ?? 'lumex-cat:v:product');
    }

    /** Drop a single cached entity projection. */
    public function forgetEntity(string $family, string $id): void
    {
        $this->cache->forget("lumex-cat:{$family}:entity:{$id}");
    }

    public function rememberEntity(string $family, string $id, int $ttl, \Closure $resolver): mixed
    {
        // Entity reads are keyed by id but gated on the family version so a
        // bulk change (e.g. re-publish) still busts them.
        $key = "lumex-cat:{$family}:v{$this->version($family)}:entity:{$id}";

        return $this->cache->remember($key, $ttl, $resolver);
    }

    /** Raw versioned entity read (null on miss) — pairs with putEntity(). */
    public function getEntity(string $family, string $id): mixed
    {
        return $this->cache->get("lumex-cat:{$family}:v{$this->version($family)}:entity:{$id}");
    }

    public function putEntity(string $family, string $id, int $ttl, mixed $value): void
    {
        $this->cache->put("lumex-cat:{$family}:v{$this->version($family)}:entity:{$id}", $value, $ttl);
    }

    /** Invalidate everything catalog-related (used by full re-imports). */
    public function flush(): void
    {
        foreach (self::VERSION_KEY as $key) {
            $this->cache->increment($key);
        }
    }
}
