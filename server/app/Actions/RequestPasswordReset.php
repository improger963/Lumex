<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\IdentityToken;
use App\Models\User;
use App\Notifications\ResetPasswordNotification;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Notification;

/**
 * Password recovery request (identity §13).
 *
 * Always returns the same shape so an attacker cannot enumerate accounts:
 * an unknown email produces no side effects and no audit row is linked to a
 * user. When the email does exist we mint a single-use, hashed, expiring
 * token and hand it to the notification system (Mailpit in dev).
 */
final class RequestPasswordReset
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @return array{delivered: bool, delivery: string}
     */
    public function handle(string $email): array
    {
        $email = mb_strtolower(trim($email));
        $user = User::query()->where('email', $email)->first();

        if ($user === null) {
            return ['delivered' => false, 'delivery' => 'queued'];
        }

        [$token] = IdentityToken::issue(
            user: $user,
            purpose: IdentityToken::PURPOSE_PASSWORD_RESET,
            ttlMinutes: (int) config('lumex.auth.tokens.password_reset_minutes', 60),
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
        );

        Notification::sendNow($user, new ResetPasswordNotification($token));

        event(new IdentityEvent(
            event: AuditEvent::PasswordResetRequested,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['email' => $email],
        ));

        return ['delivered' => true, 'delivery' => 'queued'];
    }
}
