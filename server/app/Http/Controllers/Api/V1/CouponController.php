<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Pricing\ReserveCoupon;
use App\Http\Controllers\Controller;
use App\Http\Requests\CouponReserveRequest;
use App\Http\Requests\CouponValidateRequest;
use App\Http\Resources\CouponReservationResource;
use App\Http\Resources\CouponValidationResource;
use App\Models\Coupon;
use App\Models\User;
use App\Services\Pricing\CouponValidator;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\QuoteService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Public coupon surface (Backend V5 §18 / §19 / §28).
 *
 * Validation is a pure, side-effect-free read shared with the quote engine, so
 * `/coupons/validate` and a priced cart can never disagree (§12 single benefit).
 * Reservation is the transactional checkout boundary prepared in V5 but only
 * consumed by V6 order placement (§19/§39): it needs an authenticated shopper
 * and a fresh quote, holds capacity under row locks, and is idempotent.
 */
final class CouponController extends Controller
{
    public function __construct(
        private readonly CouponValidator $validator,
        private readonly PricingEngine $engine,
        private readonly QuoteService $quotes,
        private readonly ReserveCoupon $reserve,
    ) {}

    /** POST /coupons/validate — code against an optional cart (never mutates state). */
    public function validate(CouponValidateRequest $request): JsonResponse
    {
        $ctx = $this->context($request);
        $lines = $request->lines() ?? [];

        // Price without the coupon to obtain the eligible subtotal, then validate
        // against it — one benefit path, no double application (§12/§18).
        $subtotal = $lines === []
            ? 0
            : $this->engine->quote($lines, $ctx)->subtotalMinor;

        $result = $this->validator->validate($request->code(), $subtotal, $ctx);

        return response()->json(CouponValidationResource::make($result)->resolve($request));
    }

    /** POST /coupons/reserve — authenticated, quote-bound hold (§19). */
    public function reserve(CouponReserveRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $coupon = Coupon::query()->lookup($request->code())->firstOrFail();
        $quote = $this->quotes->findFor($actor, $request->quoteId());

        $result = $this->reserve->handle($actor, $coupon, $quote, [
            'idempotencyKey' => $request->idempotencyKey(),
        ]);

        return response()->json([
            'reservation' => CouponReservationResource::make($result['reservation'])->resolve($request),
            'replayed' => (bool) $result['replayed'],
        ], $result['replayed'] ? 200 : 201);
    }

    private function context(Request $request): PricingContext
    {
        $user = $this->actor($request);

        return $user instanceof User
            ? PricingContext::forUser($user)
            : PricingContext::guest();
    }

    /** Resolve the shopper from a stateful session without forcing auth (§28). */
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
}
