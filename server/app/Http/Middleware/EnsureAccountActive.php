<?php

namespace App\Http\Middleware;

use App\Enums\AccountStatus;
use App\Exceptions\ApiException;
use App\Services\AuthSessionRecorder;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Enforces account status on every authenticated request (identity §06).
 *
 * A suspended or archived account must not be able to use a session that was
 * minted before the transition: we refuse with 403 USER_BLOCKED. Together
 * with the AuthSessionRecorder revocation performed by UpdateUser, this
 * makes suspension take effect immediately.
 */
final class EnsureAccountActive
{
    public function __construct(
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user === null) {
            return $next($request);
        }

        if ($user->status !== AccountStatus::Active) {
            $this->recorder->destroyCurrent();

            throw new ApiException(403, 'USER_BLOCKED', __('auth.user_blocked'));
        }

        // Enforce the idle timeout: if the last activity is beyond
        // lumex.auth.session.idle_seconds, drop the session.
        $idle = (int) config('lumex.auth.session.idle_seconds', 7200);
        $current = $user->sessionsLog()->whereKey(session()->getId())->first();
        if ($current !== null && $current->expires_at !== null && $current->expires_at->isPast()) {
            $this->recorder->destroyCurrent();

            throw new ApiException(401, 'SESSION_EXPIRED', __('auth.session_expired'));
        }

        $this->recorder->touchCurrentSession();

        return $next($request);
    }
}
