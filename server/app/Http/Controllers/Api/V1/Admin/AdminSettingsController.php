<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateStoreSettingsRequest;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use App\Services\Payments\PaymentMethodResolver;
use App\Services\Settings\StoreSettingsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Staff view of the store settings document.
 *
 * GET   /admin/settings                 full document, cost inputs included
 * PUT   /admin/settings/store           storefront + commercial knobs (settings)
 *
 * Phase 03 retired the separate finance write surface (`PUT settings/finance`);
 * the persisted finance block stays normalized through the store save so the
 * VAT authority and product price warnings keep working.
 *
 * Phase 05 §10 adds the read-only `paymentAvailability` projection: the payment
 * tab reports operational status from the same provider registry the checkout
 * uses, so an enabled-but-unimplemented method can never look live.
 */
final class AdminSettingsController extends Controller
{
    public function __construct(
        private readonly StoreSettingsService $settings,
        private readonly PaymentMethodResolver $paymentMethods,
        private readonly PaymentEngine $payments,
    ) {}

    public function show(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        if (! $actor->canPermission('settings')) {
            throw new ApiException(403, 'FORBIDDEN', 'Settings access denied');
        }

        return response()->json(
            $this->settings->document() + ['paymentAvailability' => $this->paymentAvailability()]
        );
    }

    public function updateStore(UpdateStoreSettingsRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $document = $this->settings->updateStore($request->payload(), $actor, $request->expectedVersion());

        return response()->json($document + ['paymentAvailability' => $this->paymentAvailability()]);
    }

    /**
     * @return array<string, array{offered: bool, online: bool, configured: bool}>
     */
    private function paymentAvailability(): array
    {
        $offered = $this->paymentMethods->enabledCodes();
        $catalogue = array_keys((array) config('lumex.orders.payment_methods', []));

        $availability = [];

        foreach (array_unique([...$catalogue, ...$offered]) as $code) {
            $online = $this->paymentMethods->isOnline($code);
            $provider = $this->payments->getProvider($code);

            $availability[$code] = [
                'offered' => in_array($code, $offered, true),
                'online' => $online,
                'configured' => ! $online || ($provider !== null && $provider->isConfigured()),
            ];
        }

        return $availability;
    }
}
