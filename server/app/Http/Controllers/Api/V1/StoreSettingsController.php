<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Settings\StoreSettingsService;
use Illuminate\Http\JsonResponse;

/**
 * Public store settings projection (real-backend parity tranche).
 *
 * GET /settings — the storefront's copy of the truth: name, tagline, contacts,
 * regions, shipping/payment availability, thresholds and delivery windows.
 *
 * Cost inputs never appear here. StoreSettingsService::publicView() strips the whole
 * finance block and the default markup, so a shopper-facing cache entry cannot leak
 * what a product costs the shop — the same rule ProductResource applies to
 * cost_price_minor (§07). Staff read the complete document through
 * Admin\AdminSettingsController instead.
 */
final class StoreSettingsController extends Controller
{
    public function __construct(private readonly StoreSettingsService $settings) {}

    public function show(): JsonResponse
    {
        return response()->json($this->settings->publicView());
    }
}
