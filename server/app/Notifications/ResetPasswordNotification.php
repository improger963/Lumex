<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Password reset email (identity §13).
 *
 * The raw token is embedded only in the reset URL the SPA reads; it never
 * appears in the plaintext body. The link points at the frontend reset route
 * so we do not depend on server-side rendering. Queued by default; the
 * mailer transports it via Mailpit in dev, SES/Postmark in production.
 */
final class ResetPasswordNotification extends Notification implements ShouldQueue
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
        $minutes = (int) config('lumex.auth.tokens.password_reset_minutes', 60);
        $url = $this->resetUrl($notifiable);

        return (new MailMessage)
            ->subject(__('auth.notifications.reset_subject'))
            ->greeting('')
            ->line(__('auth.notifications.reset_intro'))
            ->action(__('auth.notifications.reset_action'), $url)
            ->line(__('auth.notifications.reset_expiring', ['minutes' => $minutes]))
            ->line(__('auth.notifications.reset_ignore'));
    }

    private function resetUrl(object $notifiable): string
    {
        $frontend = rtrim((string) config('lumex.frontend_url'), '/');

        // Must match the public React Router route in `client/src/router.tsx`
        // (/reset-password). Two deliberate choices:
        //   - outside /account, which is auth-guarded and would bounce a
        //     signed-out visitor to /login before the token is consumed;
        //   - the token travels in the URL FRAGMENT, which browsers never send
        //     to the server, so it cannot land in nginx/Laravel request logs.
        return $frontend.'/reset-password#token='.rawurlencode($this->token);
    }
}
