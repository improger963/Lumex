<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Email verification notice (identity §12).
 *
 * Uses our own hashed token (never Laravel's signed URL) so the SPA verifies
 * by POST /auth/email/verify. The email itself links to a lightweight
 * frontend page which forwards the token to the API — keeps the flow
 * identical across demo & backend modes. The token rides in the URL fragment
 * so it never reaches nginx/Laravel request logs.
 */
final class VerifyEmailNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public function __construct(public readonly string $token) {}

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $minutes = (int) config('lumex.auth.tokens.email_verification_minutes', 1440);
        $frontend = rtrim((string) config('lumex.frontend_url'), '/');
        // Must match the public React Router route `client/src/router.tsx`
        // (/verify-email) — outside the auth-guarded /account tree, because the
        // visitor is typically signed out when the link is opened. The token
        // goes into the FRAGMENT, which browsers never send to the server.
        $url = $frontend.'/verify-email#token='.rawurlencode($this->token);

        return (new MailMessage)
            ->subject(__('auth.notifications.verify_subject'))
            ->greeting('')
            ->line(__('auth.notifications.verify_intro'))
            ->action(__('auth.notifications.verify_action'), $url)
            ->line(__('auth.notifications.verify_expiring', ['minutes' => $minutes]))
            ->line(__('auth.notifications.verify_ignore'));
    }
}
