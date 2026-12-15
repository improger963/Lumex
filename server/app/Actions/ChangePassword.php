<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;

/**
 * Change password (identity §05, §15).
 *
 * Requires the current password; after a successful change the current
 * session is kept alive but every other session is revoked, and the fresh
 * hash is written with the current Argon2id parameters.
 */
final class ChangePassword
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(User $user, string $currentPassword, string $newPassword): User
    {
        if (! Hash::check($currentPassword, $user->password)) {
            throw new ApiException(400, 'WRONG_PASSWORD', __('auth.wrong_password'));
        }

        if (Hash::check($newPassword, $user->password)) {
            throw new ApiException(422, 'PASSWORD_REUSED', __('auth.password_reused'));
        }

        $user->forceFill([
            'password' => $newPassword,
            'password_changed_at' => Carbon::now(),
            'must_change_password' => false,
        ])->save();

        $this->recorder->revokeForUser($user, keepCurrent: true);

        event(new IdentityEvent(
            event: AuditEvent::PasswordChanged,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
        ));

        return $user;
    }
}
