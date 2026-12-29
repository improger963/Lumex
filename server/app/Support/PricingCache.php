<?php

namespace App\Support;

use App\Models\PricingRevision;
use App\Services\Pricing\PricingContext;
use Illuminate\Contracts\Cache\Repository as CacheStore;

/**
 * Commercial (pricing / promotion) cache manager (Backend V5 §27 / §34).
 *
 * Mirrors CatalogCache but keys on the AUTHORITATIVE MySQL pricing revision
 * (PricingRevision::current('global')) in addition to per-family Redis counters.
 * Because every commercial write bumps that revision inside its own transaction,
 * a price key embeds it and simply misses the instant anything relevant changes —
 * a stale checkout price cannot survive an invalidation race, and the counter
 * survives a Redis flush (MySQL remains authoritative, §34). Family counters give
 * a targeted, O(1) SCAN-free bust for the realtime `invalidates` hints.
 *
 * Isolation is enforced by the segment: guest/public reads share a `public` bucket,
 * but any authenticated, group-, list- or coupon-scoped view is keyed to its own
 * segment so VIP / wholesale prices NEVER ride an unrestricted public entry (§34).
 * Admin preview reads (bypassVisibility) and time-travelling `asOf` reads opt out of
 * the cache entirely. All lifetimes are bounded by config TTLs.
 */
final class PricingCache
{
    public const FAMILY_PRICE = 'price';

    public const FAMILY_QUOTE = 'quote';

    public const FAMILY_PROMOTION = 'promotion';

    public const FAMILY_DAILY_OFFER = 'daily_offer';

    public const FAMILY_PRICE_LIST = 'price_list';

    public const FAMILY_RULES = 'rules';

    private const FAMILIES = [
        self::FAMILY_PRICE,
        self::FAMILY_QUOTE,
        self::FAMILY_PROMOTION,
        self::FAMILY_DAILY_OFFER,
        self::FAMILY_PRICE_LIST,
        self::FAMILY_RULES,
    ];

    /** Maps realtime `invalidates` hint tokens onto cache families. */
    private const HINT_MAP = [
        'prices' => self::FAMILY_PRICE,
        'price' => self::FAMILY_PRICE,
        'catalog' => self::FAMILY_PRICE,
        'quotes' => self::FAMILY_QUOTE,
        'quote' => self::FAMILY_QUOTE,
        'promotions' => self::FAMILY_PROMOTION,
        'promotion' => self::FAMILY_PROMOTION,
        'daily_offers' => self::FAMILY_DAILY_OFFER,
        'daily_offer' => self::FAMILY_DAILY_OFFER,
        'price_lists' => self::FAMILY_PRICE_LIST,
        'price_list' => self::FAMILY_PRICE_LIST,
        'rules' => self::FAMILY_RULES,
        'coupons' => self::FAMILY_RULES,
        'tax' => self::FAMILY_RULES,
    ];

    public function __construct(private readonly CacheStore $cache) {}

    /**
     * A deterministic, isolation-safe cache segment for this buyer context, or
     * null when the read must not be cached (admin preview / time-travel).
     */
    public function segment(PricingContext $ctx): ?string
    {
        // §26 / §34: previews and scheduled `asOf` reads are never cacheable.
        if ($ctx->bypassVisibility) {
            return null;
        }

        $parts = [
            $ctx->user !== null ? 'u'.$ctx->userId() : 'public',
            $ctx->group?->value ?? 'nogrp',
            $ctx->assignedList !== null ? 'l'.$ctx->assignedList->id : 'nolist',
            $ctx->couponCode !== null ? 'cp'.substr(md5($ctx->couponCode), 0, 8) : 'nocp',
            // Minute bucket keeps promotion window boundaries timely without one key/second.
            'w'.intdiv($ctx->at->getTimestamp(), 60),
        ];

        return implode(':', $parts);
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

    /**
     * Batched read-through under one family: cached entries are reused, the
     * misses are handed to the resolver together and stored individually.
     *
     * Keys are built exactly like {@see remember()}, so a batched read and a
     * single-sellable read share one entry per sellable instead of creating a
     * second source of truth — and one pricing revision is read for the whole
     * batch rather than once per key. As with remember(), null is never stored:
     * an unpriced sellable (§06) stays a miss.
     *
     * @param  array<string, string>  $suffixes  result key ⇒ key suffix
     * @param  \Closure(list<string>): array<string, mixed>  $resolver  resolves missed result keys
     * @return array<string, mixed>
     */
    public function rememberMany(string $family, string $segment, array $suffixes, int $ttl, \Closure $resolver): array
    {
        $revision = PricingRevision::current('global');
        $version = (int) ($this->cache->get("lumex-price:v:$family") ?? 0);

        $out = [];
        $pending = [];

        foreach ($suffixes as $alias => $suffix) {
            $key = $this->keyFrom($revision, $version, $family, $segment.':'.$suffix);
            $cached = $this->cache->get($key);

            if ($cached === null) {
                $pending[$alias] = $key;

                continue;
            }

            $out[$alias] = $cached;
        }

        if ($pending !== []) {
            $computed = $resolver(array_keys($pending));

            foreach ($pending as $alias => $key) {
                $value = $computed[$alias] ?? null;

                if ($value !== null) {
                    $this->cache->put($key, $value, $ttl);
                }

                $out[$alias] = $value;
            }
        }

        return $out;
    }

    /** Bump one or more families so every derived key under them misses at once. */
    public function forgetFamilies(string ...$families): void
    {
        foreach ($families as $family) {
            if (in_array($family, self::FAMILIES, true)) {
                $this->cache->increment("lumex-price:v:$family");
            }
        }
    }

    /**
     * React to a realtime `invalidates` hint: always bust the price family (any
     * commercial write moves prices) plus the explicitly named families (§34).
     *
     * @param  list<string>  $invalidates
     */
    public function applyInvalidation(array $invalidates): void
    {
        $families = [self::FAMILY_PRICE];
        foreach ($invalidates as $token) {
            $family = self::HINT_MAP[$token] ?? null;
            if ($family !== null) {
                $families[] = $family;
            }
        }
        $this->forgetFamilies(...array_unique($families));
    }

    public function ttl(string $family): int
    {
        return match ($family) {
            self::FAMILY_QUOTE => (int) config('lumex.pricing.cache.quote_ttl', 120),
            self::FAMILY_PROMOTION, self::FAMILY_DAILY_OFFER => (int) config('lumex.pricing.cache.promotion_ttl', 120),
            default => (int) config('lumex.pricing.cache.catalog_ttl', 300),
        };
    }

    private function key(string $family, string $key): string
    {
        return $this->keyFrom(PricingRevision::current('global'), $this->version($family), $family, $key);
    }

    private function keyFrom(int $revision, int $version, string $family, string $key): string
    {
        return "lumex-price:$family:r$revision:v$version:$key";
    }

    private function version(string $family): int
    {
        return (int) ($this->cache->get("lumex-price:v:$family") ?? 0);
    }
}
