<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\UpdateCustomerProfile;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateProfileRequest;
use App\Http\Resources\AccountProfileResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer self-service profile (identity §11).
 *
 * GET   /account/profile — combined user + profile + security payload
 * PATCH /account/profile — updates whitelisted fields on both projections
 *
 * Admin-driven user changes go through Admin\UserController and a distinct
 * Action; this endpoint deliberately ignores privileged attributes.
 */
final class AccountController extends Controller
{
    public function __construct(private readonly UpdateCustomerProfile $update) {}

    public function show(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user()->loadMissing('profile');

        return response()->json(
            AccountProfileResource::make($user)->resolve($request)
        );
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
}
