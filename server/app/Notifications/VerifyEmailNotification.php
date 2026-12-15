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
 * identical across demo & backend modes.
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
        $url = $frontend.'/account/verify-email?token='.$this->token;

        return (new MailMessage)
            ->subject(__('auth.notifications.verify_subject'))
            ->greeting('')
            ->line(__('auth.notifications.verify_intro'))
            ->action(__('auth.notifications.verify_action'), $url)
            ->line(__('auth.notifications.verify_expiring', ['minutes' => $minutes]))
            ->line(__('auth.notifications.verify_ignore'));
    }
}
