<?php

namespace App\Http\Resources;

use App\Models\CustomerProfile;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Combined customer view returned by GET/PATCH /account/profile.
 *
 * Field names follow `BackendAccountProfileView` in
 * client/src/services/http/auth.ts.
 *
 * @mixin User
 */
final class AccountProfileResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var User $user */
        $user = $this->resource;

        /** @var CustomerProfile|null $profile */
        $profile = $user->relationLoaded('profile') ? $user->profile : $user->profile()->first();
        $activeSessions = $user->sessionsLog()
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->count();

        return [
            'user' => new UserResource($user),
            'profile' => $profile?->toWireShape() ?? [
                'preferredLanguage' => $user->locale ?? 'hy',
                'firstName' => null,
                'lastName' => null,
                'companyName' => null,
                'taxId' => null,
                'preferences' => [],
            ],
            'security' => [
                'emailVerified' => $user->hasVerifiedEmail(),
                'passwordChangedAt' => $user->password_changed_at?->toIso8601String(),
                'lastLoginAt' => $user->last_login_at?->toIso8601String(),
                'activeSessions' => $activeSessions,
            ],
        ];
    }
}
