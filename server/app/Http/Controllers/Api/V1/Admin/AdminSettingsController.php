<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateStoreSettingsRequest;
use App\Models\User;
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
 */
final class AdminSettingsController extends Controller
{
    public function __construct(private readonly StoreSettingsService $settings) {}

    public function show(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        if (! $actor->canPermission('settings')) {
            throw new ApiException(403, 'FORBIDDEN', 'Settings access denied');
        }

        return response()->json($this->settings->document());
    }

    public function updateStore(UpdateStoreSettingsRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        return response()->json(
            $this->settings->updateStore($request->payload(), $actor, $request->expectedVersion())
        );
    }
}
