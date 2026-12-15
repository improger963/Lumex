<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\IdentityToken;
use App\Models\User;
use App\Notifications\VerifyEmailNotification;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;

/**
 * Email verification (identity §12).
 *
 * Two consumption paths:
 *   - SPA: POST /auth/email/verify with a token in the body → {@see self::consume()}.
 *   - Laravel's signed URL (email link hits GET /auth/email/verify/{id}/{hash}):
 *     the signed controller calls {@see self::consumeByUserId()} after
 *     validating the signature.
 *
 * Requests for a new token are always answered identically regardless of
 * whether the account exists, so the endpoint is not an oracle.
 */
final class VerifyEmailAction
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @return array{delivered: bool, delivery: string}
     */
    public function requestToken(User $user): array
    {
        if ($user->hasVerifiedEmail()) {
            return ['delivered' => false, 'delivery' => 'already-verified'];
        }

        [$token] = IdentityToken::issue(
            user: $user,
            purpose: IdentityToken::PURPOSE_EMAIL_VERIFICATION,
            ttlMinutes: (int) config('lumex.auth.tokens.email_verification_minutes', 1440),
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
        );

        Notification::sendNow($user, new VerifyEmailNotification($token));

        event(new IdentityEvent(
            event: AuditEvent::EmailVerificationRequested,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
        ));

        return ['delivered' => true, 'delivery' => 'queued'];
    }

    public function consume(string $token): User
    {
        $user = IdentityToken::consume($token, IdentityToken::PURPOSE_EMAIL_VERIFICATION);

        if ($user === null) {
            throw new ApiException(400, 'TOKEN_INVALID', __('auth.token_invalid'));
        }

        return $this->markVerified($user);
    }

    public function consumeByUserId(int $userId): User
    {
        $user = User::query()->findOrFail($userId);

        // Signed URL flow: mark verified directly, no token record required.
        return $this->markVerified($user);
    }

    private function markVerified(User $user): User
    {
        if (! $user->hasVerifiedEmail()) {
            $user->forceFill(['email_verified_at' => Carbon::now()])->save();
        }

        event(new IdentityEvent(
            event: AuditEvent::EmailVerified,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
        ));

        return $user;
    }
}
