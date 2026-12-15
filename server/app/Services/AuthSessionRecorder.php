<?php

namespace App\Services;

use App\Models\User;
use App\Models\UserSession;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Session;

/**
 * Records and revokes the persistent session metadata that backs
 * GET /auth/sessions, logout-all and per-device revocation.
 *
 * The actual Laravel session store lives in Redis (SESSION_DRIVER=redis);
 * this recorder maintains the descriptive shadow rows the SPA needs. On
 * revoke we destroy the underlying Redis session too, so the auth guard
 * sees an anonymous user on the next hit.
 */
final class AuthSessionRecorder
{
    public function recordLogin(User $user, Request $request): UserSession
    {
        $now = Carbon::now();
        $absolute = (int) config('lumex.auth.session.absolute_seconds', 1_209_600);

        return UserSession::query()->updateOrCreate(
            ['id' => (string) $user->session_id ?: Session::getId()],
            [
                'user_id' => $user->id,
                'created_at' => $now,
                'last_used_at' => $now,
                'expires_at' => $now->copy()->addSeconds($absolute),
                'ip_address' => $request->ip(),
                'user_agent' => (string) $request->userAgent(),
                'device_label' => $this->describeDevice((string) $request->userAgent()),
            ],
        );
    }

    public function touchCurrentSession(): void
    {
        $id = Session::getId();
        if ($id === '') {
            return;
        }

        UserSession::query()
            ->whereKey($id)
            ->update(['last_used_at' => Carbon::now()]);
    }

    public function destroyCurrent(): void
    {
        $id = Session::getId();
        if ($id === '') {
            return;
        }
        UserSession::query()->whereKey($id)->delete();
        Session::getHandler()?->destroy($id);
        Session::flush();
    }

    /**
     * Revokes every session belonging to the user (optionally keeping the
     * current one). Returns the number of rows removed.
     */
    public function revokeForUser(User $user, bool $keepCurrent = false): int
    {
        $currentId = $keepCurrent ? Session::getId() : null;

        $query = UserSession::query()->where('user_id', $user->id);
        if ($currentId !== null && $currentId !== '') {
            $query->whereKeyNot($currentId);
        }

        $ids = (clone $query)->pluck('id')->all();
        $count = $query->delete();

        $handler = Session::getHandler();
        foreach ($ids as $id) {
            $handler?->destroy((string) $id);
        }

        // Invalidate the current guard binding for this process to avoid
        // accidentally returning the old user until the next request.
        if (! $keepCurrent) {
            Auth::guard('web')->forgetUser();
        }

        return $count;
    }

    public function revokeOne(User $user, string $sessionId): bool
    {
        $deleted = UserSession::query()
            ->whereKey($sessionId)
            ->where('user_id', $user->id)
            ->delete();

        if ($deleted > 0) {
            Session::getHandler()?->destroy($sessionId);
        }

        return $deleted > 0;
    }

    /**
     * Best-effort browser / OS summary for the "Active sessions" UI.
     * Never used for authorization; the caller must treat it as descriptive.
     */
    private function describeDevice(string $userAgent): ?string
    {
        if ($userAgent === '') {
            return null;
        }

        $browser = match (true) {
            str_contains($userAgent, 'Edg') => 'Edge',
            str_contains($userAgent, 'OPR') || str_contains($userAgent, 'Opera') => 'Opera',
            str_contains($userAgent, 'Firefox') => 'Firefox',
            str_contains($userAgent, 'Chrome') => 'Chrome',
            str_contains($userAgent, 'Safari') => 'Safari',
            default => 'Browser',
        };

        $os = match (true) {
            str_contains($userAgent, 'Windows') => 'Windows',
            str_contains($userAgent, 'Mac OS X') => 'macOS',
            str_contains($userAgent, 'Android') => 'Android',
            str_contains($userAgent, 'iPhone') || str_contains($userAgent, 'iPad') => 'iOS',
            str_contains($userAgent, 'Linux') => 'Linux',
            default => 'Unknown OS',
        };

        return "{$browser} · {$os}";
    }
}
