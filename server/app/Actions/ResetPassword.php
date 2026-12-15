<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\IdentityToken;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Consume a password reset token and set the new password.
 *
 * The Action revokes every session of the user (identity §05), stamps
 * `password_changed_at` and marks the account for the "must change on next
 * login" flow. Raw tokens never reach the DB or the logs.
 */
final class ResetPassword
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(string $token, string $newPassword): User
    {
        $user = IdentityToken::consume($token, IdentityToken::PURPOSE_PASSWORD_RESET);

        if ($user === null) {
            throw new ApiException(400, 'TOKEN_INVALID', __('auth.token_invalid'));
        }

        $user->forceFill([
            'password' => $newPassword,
            'password_changed_at' => Carbon::now(),
            'must_change_password' => false,
        ])->save();

        $this->recorder->revokeForUser($user, keepCurrent: false);

        event(new IdentityEvent(
            event: AuditEvent::PasswordResetCompleted,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
        ));

        return $user;
    }
}
