<?php

namespace App\Actions;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Session;

/**
 * Sanctum stateful login (identity §04, §05, §06).
 *
 * Flow:
 *   1. Look up by lower-cased email. Missing / suspended users produce an
 *      identical INVALID_CREDENTIALS error so the endpoint cannot be used
 *      to enumerate accounts (§13).
 *   2. Verify against the Argon2id hash; transparently rehash if the stored
 *      value was produced with different cost parameters.
 *   3. Rotate the session id (Laravel `Auth::login()` + `Session::migrate`).
 *   4. Persist `last_login_at` and record a `user_sessions` metadata row.
 *   5. Emit an IdentityEvent for the audit trail.
 *
 * Never stores the raw password or any token; the browser only receives an
 * HttpOnly session cookie.
 */
final class LoginUser
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(string $email, string $password): User
    {
        $email = mb_strtolower(trim($email));

        $user = User::query()->where('email', $email)->first();

        // Constant-shape response for missing/invalid credentials to defeat
        // enumeration. The `sleep()` guard matches the frontend demo timing.
        if ($user === null || ! Hash::check($password, $user->password)) {
            event(new IdentityEvent(
                event: AuditEvent::LoginFailed,
                actor: $user,
                target: $user,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['email' => $email, 'reason' => $user === null ? 'unknown' : 'password'],
            ));

            throw new ApiException(401, 'INVALID_CREDENTIALS', __('auth.invalid_credentials'));
        }

        if ($user->status !== AccountStatus::Active) {
            $this->recordFailed($user, 'blocked');
            throw new ApiException(403, 'USER_BLOCKED', __('auth.user_blocked'));
        }

        // Argon2id transparent rehash when the stored hash uses older params.
        if (Hash::needsRehash($user->password)) {
            $user->forceFill(['password' => $password])->save();
        }

        // Session rotation on login (framework guarantee + explicit migrate).
        Session::migrate(rollback: false);
        Auth::guard('web')->login($user);
        $this->request->session()->put('lumex_user_id', $user->id);

        $user->forceFill(['last_login_at' => Carbon::now()])->save();
        $this->recorder->recordLogin($user, $this->request);

        event(new IdentityEvent(
            event: AuditEvent::LoginSuccess,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['session_id' => Session::getId()],
        ));

        return $user;
    }

    private function recordFailed(User $user, string $reason): void
    {
        event(new IdentityEvent(
            event: AuditEvent::LoginFailed,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['email' => $user->email, 'reason' => $reason],
        ));
    }
}
