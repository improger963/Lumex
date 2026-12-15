<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\LoginUser;
use App\Actions\LogoutAllDevices;
use App\Actions\LogoutUser;
use App\Actions\RegisterCustomer;
use App\Http\Controllers\Controller;
use App\Http\Requests\LoginRequest;
use App\Http\Requests\RegisterRequest;
use App\Http\Resources\AuthResultResource;
use App\Http\Resources\UserResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Public authentication endpoints (identity §04, §05, §06).
 *
 * Contract mirrors client/src/services/http/auth.ts exactly:
 *   POST /auth/register   -> BackendAuthResult
 *   POST /auth/login      -> BackendAuthResult
 *   GET  /auth/me         -> BackendAuthUser | null payload
 *   POST /auth/logout     -> 204
 *   POST /auth/logout-all -> 204
 *
 * The credential itself is a Sanctum stateful session cookie; `token` is
 * returned empty and `csrfToken` mirrors the readable double-submit cookie.
 * Registration never trusts a privileged role or status field from the body —
 * RegisterCustomer hard-codes `customer` + `active`.
 */
final class AuthController extends Controller
{
    public function __construct(
        private readonly LoginUser $login,
        private readonly LogoutUser $logout,
        private readonly LogoutAllDevices $logoutAll,
        private readonly RegisterCustomer $register,
    ) {}

    public function register(RegisterRequest $request): JsonResponse
    {
        $user = $this->register->handle($request->validated());

        return $this->authResult($request, $user, status: 201);
    }

    public function login(LoginRequest $request): JsonResponse
    {
        $user = $this->login->handle(
            (string) $request->validated('email'),
            (string) $request->validated('password'),
        );

        return $this->authResult($request, $user);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user();

        if (! $user instanceof User) {
            return response()->json(['user' => null, 'permissions' => []]);
        }

        return response()->json([
            'user' => UserResource::make($user)->resolve($request),
            'permissions' => $user->permissions(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $this->logout->handle($request->user());

        return response()->json(null, 204);
    }

    public function logoutAll(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->logoutAll->handle($user, includeCurrent: true);

        return response()->json(null, 204);
    }

    private function authResult(Request $request, User $user, int $status = 200): JsonResponse
    {
        // Under a real SPA request the session is started by Sanctum's
        // stateful middleware; tests / edge clients may omit the Origin /
        // Referer header, in which case we return an empty CSRF mirror and
        // let IssueCsrfCookie mint one on the next hit.
        $csrf = $request->hasSession() ? (string) $request->session()->token() : '';

        $payload = AuthResultResource::make(
            $user,
            $user->permissions(),
            $csrf,
        )->resolve($request);

        return response()->json($payload, $status);
    }
}
