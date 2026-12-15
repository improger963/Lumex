<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Public user projection returned by /auth/me and /admin/users.
 *
 * Field names follow `BackendAuthUser` (client/src/services/http/auth.ts):
 * camelCase, string ids, ISO-8601 UTC timestamps. Password, remember
 * token, blocked_reason and admin metadata are never leaked through this
 * resource unless the caller holds the `users` permission (identity §10).
 *
 * @mixin User
 */
final class UserResource extends JsonResource
{
    public function __construct(User $user, private readonly bool $withAdminFields = false)
    {
        parent::__construct($user);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var User $user */
        $user = $this->resource;

        $payload = [
            'id' => (string) $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => (string) ($user->phone ?? ''),
            'role' => $user->primaryRole(),
            'roles' => $user->roleNames(),
            'blocked' => $user->isBlocked(),
            'emailVerified' => $user->hasVerifiedEmail(),
            'lastLoginAt' => $user->last_login_at?->toIso8601String(),
            'createdAt' => $user->created_at?->toIso8601String(),
        ];

        if ($this->withAdminFields) {
            $payload['adminNote'] = $user->admin_note;
            $payload['status'] = $user->status->value;
        }

        return $payload;
    }
}
