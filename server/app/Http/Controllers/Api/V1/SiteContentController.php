<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Content\SiteContentAssembler;
use App\Support\SiteContentCache;
use Illuminate\Http\JsonResponse;

/**
 * Public site content (V9 §1).
 *
 * One endpoint carries the whole storefront CMS: homepage sections, live banners
 * and hero slides, the daily-offer merchandising slot, FAQ, legal/contact copy,
 * published pages, SEO defaults and the public media URL map. It is the same
 * document the mock served, assembled from real records, so the client needs no
 * second data source and never falls back to baked-in copy in backend mode.
 *
 * Drafts are structurally absent: the assembler only projects effective records,
 * so an unpublished campaign cannot leak through this route regardless of who
 * asks. Staff preview lives on the admin surface instead.
 *
 * Cached as a single versioned key (§24) — the counter bumps on every committed
 * content or media mutation, so a publish is visible on the next request rather
 * than after the TTL.
 */
final class SiteContentController extends Controller
{
    public function __construct(
        private readonly SiteContentAssembler $assembler,
        private readonly SiteContentCache $cache,
    ) {}

    public function index(): JsonResponse
    {
        $ttl = (int) config('lumex.content.cache_ttl', 300);

        $content = $this->cache->rememberPublic(
            $ttl,
            fn (): array => $this->assembler->assemble(false),
        );

        return response()->json($content);
    }
}
