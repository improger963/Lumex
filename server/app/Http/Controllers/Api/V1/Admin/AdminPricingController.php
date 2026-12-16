<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\RecordBasePrice;
use App\Http\Controllers\Controller;
use App\Http\Requests\PricingPreviewRequest;
use App\Http\Requests\RecordBasePriceRequest;
use App\Http\Resources\PricingResultResource;
use App\Models\User;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\QuoteService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;

/**
 * Authoritative pricing preview + stored base-price recording (Backend V5 §26 / §25 / §29).
 *
 * Preview (§26) runs the real engine through the identical code path as a shopper
 * quote but never persists and never consumes a coupon or touches inventory — and
 * renders the SAME PricingResultResource, so an admin sees exactly what a customer
 * would. Base-price writes are journalled to price history inside RecordBasePrice;
 * the endpoint only authorises (`priceLists`) and forwards.
 */
final class AdminPricingController extends Controller
{
    public function __construct(
        private readonly QuoteService $quotes,
        private readonly RecordBasePrice $recordBasePrice,
    ) {}

    /** POST /admin/pricing/preview — side-effect-free engine run for staff (§26). */
    public function preview(PricingPreviewRequest $request): JsonResponse
    {
        // Authorisation is carried by the Form Request: any of priceLists /
        // discounts / customerPricing may preview, so no single-capability
        // policy applies here (§26).
        $customer = null;
        if (($userId = $request->customerUserId()) !== null) {
            $customer = User::query()->find($userId);
        }

        $at = $request->asOf() !== null ? CarbonImmutable::parse($request->asOf(), 'UTC') : null;

        $ctx = PricingContext::forUser($customer, $request->couponCode(), $at, bypassVisibility: true);

        $result = $this->quotes->preview($request->lines(), $ctx);

        return response()->json(['pricing' => PricingResultResource::make($result)->resolve($request)]);
    }

    /** POST /admin/pricing/sellables/{type}/{id}/base-price — stored base price (§25). */
    public function basePrice(RecordBasePriceRequest $request, string $type, int $id): JsonResponse
    {
        // The Form Request gates on the `products` capability (base price is a
        // stored product attribute); RecordBasePrice journals every change.
        $result = $this->recordBasePrice->handle(
            $request->user(),
            $type,
            $id,
            $request->payload(),
        );

        return response()->json([
            'changed' => (bool) $result['changed'],
            'previousMinor' => $result['previous_minor'],
            'newMinor' => $result['new_minor'],
        ]);
    }
}
