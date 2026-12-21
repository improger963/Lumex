<?php

namespace App\Support;

use Illuminate\Contracts\Cache\Repository as CacheStore;

/**
 * Site-content cache manager (V9 §1, §24).
 *
 * The public aggregate is one read per storefront page view and it is
 * identical for every visitor, so it is cached under a single versioned key.
 * A version counter (not a SCAN) is bumped after any content or media
 * mutation, which is O(1) and cannot leave a stale homepage standing.
 *
 * Invalidation must happen AFTER the transaction commits, exactly like
 * CatalogCache: caching a half-applied publication state is worse than not
 * caching at all. The staff preview is deliberately never cached, because it
 * depends on who is asking.
 */
final class SiteContentCache
{
    private const VERSION_KEY = 'lumex-content:v:site';

    private const PUBLIC_KEY = 'lumex-content:public:v';

    public function __construct(private readonly CacheStore $cache) {}

    public function version(): int
    {
        return (int) ($this->cache->get(self::VERSION_KEY) ?? 0);
    }

    public function rememberPublic(int $ttl, \Closure $resolver): mixed
    {
        $key = self::PUBLIC_KEY.$this->version();
        $content = $this->cache->get($key);
        $boundary = is_array($content) ? ($content['nextScheduleChangeAt'] ?? null) : null;
        // A boundary request must not receive the previously filtered aggregate,
        // even when the cache backend rounds expiration to whole seconds.
        if ($content !== null && ($boundary === null || $boundary > now()->getTimestampMs())) {
            return $content;
        }
        $content = $resolver();
        $boundary = is_array($content) ? ($content['nextScheduleChangeAt'] ?? null) : null;
        if ($boundary !== null) {
            $ttl = min($ttl, max(1, (int) ceil(($boundary - now()->getTimestampMs()) / 1000)));
        }
        $this->cache->put($key, $content, max(1, $ttl));

        return $content;
    }

    /** Drop the cached public aggregate (called after every committed change). */
    public function forgetPublic(): void
    {
        $this->cache->increment(self::VERSION_KEY);
    }
}
