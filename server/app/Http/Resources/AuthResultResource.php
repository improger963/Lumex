<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Login / register / password-change payload matching the SPA's
 * `BackendAuthResult` (client/src/services/http/auth.ts).
 *
 * `token` is intentionally empty: the credential lives in the HttpOnly
 * session cookie, never in the body. `csrfToken` mirrors the readable
 * `lumex_csrf` cookie so the SPA can pre-populate its double-submit header
 * on the very next unsafe request.
 *
 * @mixin User
 */
final class AuthResultResource extends JsonResource
{
    /**
     * @param  list<string>  $permissions
     */
    public function __construct(
        User $user,
        private readonly array $permissions,
        private readonly string $csrfToken,
        private readonly ?\DateTimeInterface $expiresAt = null,
        private readonly ?\DateTimeInterface $absoluteExpiresAt = null,
    ) {
        parent::__construct($user);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var User $user */
        $user = $this->resource;
        $idle = (int) config('lumex.auth.session.idle_seconds', 7200);
        $absolute = (int) config('lumex.auth.session.absolute_seconds', 1_209_600);
        $now = $request->timestamp ?? time();

        return [
            'user' => new UserResource($user),
            'permissions' => $this->permissions,
            'token' => '',
            'csrfToken' => $this->csrfToken,
            'expiresAt' => $this->expiresAt?->format(\DateTimeInterface::ATOM)
                ?? gmdate(\DateTimeInterface::ATOM, $now + $idle),
            'absoluteExpiresAt' => $this->absoluteExpiresAt?->format(\DateTimeInterface::ATOM)
                ?? gmdate(\DateTimeInterface::ATOM, $now + $absolute),
        ];
    }
}
