<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateFinanceSettingsRequest;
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
 * PUT   /admin/settings/finance         owner's cost/tax sheet (finance)
 *
 * The read is deliberately multi-capability: the operator holding `settings` and the
 * accountant holding `finance` must both see the same document they are editing, and
 * neither may see the other's write surface. Because `can.permission:*` answers a
 * single capability, the union is checked here — the same way AdminPricingController's
 * multi-capability preview does — and every write keeps its own strict grant.
 */
final class AdminSettingsController extends Controller
{
    public function __construct(private readonly StoreSettingsService $settings) {}

    public function show(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        if (! $actor->canPermission('settings') && ! $actor->canPermission('finance')) {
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

    public function updateFinance(UpdateFinanceSettingsRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        return response()->json($this->settings->updateFinance($request->payload(), $actor));
    }
}
