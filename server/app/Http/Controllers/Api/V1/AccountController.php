<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\DeleteCustomerAccount;
use App\Actions\UpdateCustomerProfile;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateProfileRequest;
use App\Http\Resources\AccountProfileResource;
use App\Models\User;
use App\Services\Pricing\PricingContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer self-service profile (identity §11).
 *
 * GET   /account/profile    — combined user + profile + security payload
 * PATCH /account/profile    — updates whitelisted fields on both projections
 * GET   /account/pricing-group — the caller's own commercial tier
 * DELETE /account           — closes the account, password-confirmed
 *
 * Admin-driven user changes go through Admin\UserController and a distinct
 * Action; this endpoint deliberately ignores privileged attributes.
 */
final class AccountController extends Controller
{
    public function __construct(
        private readonly UpdateCustomerProfile $update,
        private readonly DeleteCustomerAccount $deleteAccount,
    ) {}

    public function show(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user()->loadMissing('profile');

        return response()->json(
            AccountProfileResource::make($user)->resolve($request)
        );
    }

    /**
     * The caller's live commercial tier, resolved exactly the way the pricing engine
     * resolves it (Backend V5 §08).
     *
     * This is an identity attribute, not a price: the storefront uses it only to label
     * a wholesale/VIP ladder it is showing, while every figure the tier produces comes
     * back on the server-priced product, cart and checkout payloads. The id comes from
     * the session, so a shopper can never read someone else's classification, and an
     * expired or revoked assignment simply reports `null`.
     */
    public function pricingGroup(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        return response()->json([
            'group' => PricingContext::forUser($user)->group?->value,
        ]);
    }

    public function update(UpdateProfileRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $updated = $this->update->handle($user, $request->validated());
        $updated->loadMissing('profile');

        return response()->json(
            AccountProfileResource::make($updated)->resolve($request)
        );
    }

    /**
     * Closes the caller's own account.
     *
     * The password is re-checked inside the Action — a live session cookie is not
     * consent to erase a customer's address book. Deletion is soft for the identity
     * and hard for the working rows; see DeleteCustomerAccount for exactly what
     * survives and why.
     */
    public function destroy(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $data = $request->validate([
            'password' => ['required', 'string', 'max:4096'],
        ]);

        $this->deleteAccount->handle($user, (string) $data['password']);

        return response()->json(['ok' => true]);
    }
}
