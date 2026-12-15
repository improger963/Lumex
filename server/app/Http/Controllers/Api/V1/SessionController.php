<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\LogoutAllDevices;
use App\Actions\RevokeSession;
use App\Http\Controllers\Controller;
use App\Http\Resources\AccountSessionResource;
use App\Models\User;
use App\Models\UserSession;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Session;

/**
 * Session management (identity §06, §15).
 *
 * GET    /auth/sessions          — list active sessions of the caller
 * DELETE /auth/sessions          — sign out every other device
 * DELETE /auth/sessions/{id}     — sign out a specific device
 *
 * Rows come from the persistent user_sessions metadata table; the actual
 * store lives in Redis and is destroyed on revoke by AuthSessionRecorder.
 */
final class SessionController extends Controller
{
    public function __construct(
        private readonly RevokeSession $revoke,
        private readonly LogoutAllDevices $logoutAll,
    ) {}

    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $current = Session::getId();

        $rows = UserSession::query()
            ->where('user_id', $user->id)
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->orderByDesc('last_used_at')
            ->get();

        return response()->json([
            'items' => $rows
                ->map(fn (UserSession $s) => AccountSessionResource::make($s, $current)->resolve($request))
                ->all(),
        ]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $ok = $this->revoke->handle($user, $id);

        return $ok
            ? response()->json(null, 204)
            : response()->json(['message' => __('auth.token_invalid')], 404);
    }

    public function destroyAll(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $count = $this->logoutAll->handle($user, includeCurrent: false);

        return response()->json(['revoked' => $count]);
    }
}
