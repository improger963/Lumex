<?php

namespace App\Http\Controllers\Api\V1;

use App\Domain\Money;
use App\Enums\PriceQuotePurpose;
use App\Http\Controllers\Controller;
use App\Http\Requests\PricingQuoteRequest;
use App\Http\Resources\DailyOfferResource;
use App\Http\Resources\PriceQuoteResource;
use App\Models\User;
use App\Services\Pricing\DailyOffers;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\QuoteService;
use App\Services\Pricing\UnitPrice;
use App\Support\PricingCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Public pricing surface (Backend V5 §22 / §28).
 *
 * Two authoritative read paths, both identity-derived from the stateful session
 * and never from the body: a single-sellable price resolution for product cards
 * and PDPs, and a full multi-line quote that persists an immutable snapshot. A
 * guest is priced as a guest; an authenticated shopper automatically picks up
 * their server-resolved wholesale/VIP list and any live assignment (§08). Prices,
 * discounts and tax are computed only here — the client mirrors them (§03).
 */
final class PricingController extends Controller
{
    public function __construct(
        private readonly PricingEngine $engine,
        private readonly QuoteService $quotes,
        private readonly DailyOffers $dailyOffers,
        private readonly PricingCache $cache,
    ) {}

    /** GET /pricing/price?type=&id=&qty= — one sellable, V1 PricingSummary shape. */
    public function price(Request $request): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', 'string', 'in:product,variant'],
            'id' => ['required', 'integer', 'min:1'],
            'qty' => ['nullable', 'numeric', 'gt:0', 'lte:100000'],
        ]);

        $ctx = $this->context($request, null);

        // Cache only the public projection, keyed on the isolated buyer segment;
        // the authoritative revision is embedded so any price write busts it (§34).
        $resolve = fn (): ?array => ($unit = $this->engine->priceSellable(
            (string) $data['type'],
            (int) $data['id'],
            $ctx,
            (string) ($data['qty'] ?? '1'),
        )) === null ? null : $this->summary($unit);

        $summary = $this->read(
            PricingCache::FAMILY_PRICE,
            $ctx,
            "card:{$data['type']}:{$data['id']}:".($data['qty'] ?? '1'),
            $resolve,
        );

        if ($summary === null) {
            return response()->json([
                'message' => __('pricing.errors.SELLABLE_NOT_FOUND'),
            ], 404);
        }

        return response()->json(['price' => $summary]);
    }

    /** POST /pricing/quote — persist an authoritative cart/checkout quote. */
    public function quote(PricingQuoteRequest $request): JsonResponse
    {
        $user = $this->actor($request);
        $ctx = $this->context($request, $request->couponCode());

        $quote = $this->quotes->quote(
            $request->lines(),
            $ctx,
            PriceQuotePurpose::Cart,
            $user,
            $request->idempotencyKey(),
        );

        return response()->json(
            ['quote' => PriceQuoteResource::make($quote)->resolve($request)],
            201,
        );
    }

    /** GET /pricing/quotes/{publicId} — ownership-gated re-read of a snapshot. */
    public function show(Request $request, string $publicId): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $quote = $this->quotes->findFor($user, $publicId);
        $this->authorize('view', $quote);

        return response()->json(['quote' => PriceQuoteResource::make($quote)->resolve($request)]);
    }

    /** GET /pricing/daily-offer — the single live storefront offer, or null (§20). */
    public function dailyOffer(Request $request): JsonResponse
    {
        $ctx = $this->context($request, null);

        $offer = $this->read(
            PricingCache::FAMILY_DAILY_OFFER,
            $ctx,
            'current',
            fn (): ?array => $this->dailyOffers->current($ctx),
        );

        return response()->json([
            'offer' => $offer === null ? null : DailyOfferResource::make($offer)->resolve($request),
        ]);
    }

    /**
     * Read-through the pricing cache for a public projection, or compute directly
     * when the context is uncacheable (admin preview / time-travel). Null is never
     * stored as a hit — a genuine miss keeps returning the resolver result (§34).
     *
     * @param  \Closure(): (array<string, mixed>|null)  $resolve
     * @return array<string, mixed>|null
     */
    private function read(string $family, PricingContext $ctx, string $key, \Closure $resolve): ?array
    {
        $segment = $this->cache->segment($ctx);

        if ($segment === null) {
            return $resolve();
        }

        return $this->cache->remember($family, $segment.':'.$key, $this->cache->ttl($family), $resolve);
    }

    private function context(Request $request, ?string $couponCode): PricingContext
    {
        $user = $this->actor($request);

        return $user instanceof User
            ? PricingContext::forUser($user, $couponCode)
            : PricingContext::guest($couponCode);
    }

    /**
     * Opportunistically resolve the shopper from the stateful session without
     * forcing authentication — public pricing stays open to guests (V5 §28).
     */
    private function actor(Request $request): ?User
    {
        if ($request->user() instanceof User) {
            return $request->user();
        }

        try {
            return $request->user('sanctum');
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Project a UnitPrice onto the storefront PricingSummary contract
     * (major-unit money, stable source/status vocabulary) — §22/§28.
     *
     * @return array<string, mixed>
     */
    private function summary(UnitPrice $unit): array
    {
        return [
            'basePrice' => $this->major($unit->baseMinor),
            'effectivePrice' => $this->major($unit->finalMinor),
            'discountAmount' => $this->major($unit->discountMinor()),
            'discountPercent' => $unit->discountPercent(),
            'source' => $unit->source,
            'status' => $unit->status,
            'currency' => $unit->currency,
            'priceListCode' => $unit->priceListCode,
            'promotionId' => $unit->promotionId === null ? null : (string) $unit->promotionId,
            'startsAt' => $unit->startsAt?->toIso8601String(),
            'endsAt' => $unit->endsAt?->toIso8601String(),
            'tier' => $unit->tier,
            'applied' => $unit->applied,
            'rejected' => $unit->rejected,
        ];
    }

    private function major(int $minorUnits): float
    {
        return (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
