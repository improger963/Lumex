<?php

namespace App\Services\Telegram;

use RuntimeException;
use Throwable;

/**
 * A Telegram Bot API failure, sanitized at construction (Telegram Business
 * Notification Center §8).
 *
 * The bot token lives in the request URL Telegram's SDK would surface
 * (`…/bot{token}/sendMessage`), so every HTTP exception and API error body is
 * passed through {@see self::sanitize()} before anything may keep it. The
 * outbox `error` column, the audit metadata and the admin delivery screen all
 * render this text — none of them may ever echo a credential.
 */
class TelegramApiException extends RuntimeException
{
    public function __construct(
        string $message,
        private readonly int $telegramCode = 0,
        private readonly ?int $retryAfter = null,
    ) {
        parent::__construct(self::sanitize($message));
    }

    /** HTTP 429 (or any error) carrying Telegram's own retry hint, when given. */
    public function retryAfter(): ?int
    {
        return $this->retryAfter;
    }

    public function telegramCode(): int
    {
        return $this->telegramCode;
    }

    /** Whether Telegram told us to slow down rather than the call failing outright. */
    public function isRateLimited(): bool
    {
        return $this->telegramCode === 429;
    }

    /** Strip anything that looks like a bot token out of a message. */
    public static function sanitize(string $text): string
    {
        $envToken = (string) config('lumex.communication.telegram.bot_token', '');

        if ($envToken !== '') {
            $text = str_replace($envToken, '[REDACTED]', $text);
        }

        // Admin-managed (encrypted) tokens resolve through the same resolver
        // the request URL was built from — scrub those too, so no log line or
        // stored error can ever echo a credential regardless of its source.
        try {
            $resolved = TelegramConfig::botToken();

            if ($resolved !== '') {
                $text = str_replace($resolved, '[REDACTED]', $text);
            }
        } catch (Throwable) {
            // Sanitizing must never itself fail; the URL-shape scrub below
            // still covers the token even if resolution broke.
        }

        // Guzzle/Http exception messages also carry the full URL; the token
        // sits between `/bot` and `/{method}`, so that shape is scrubbed too
        // even if the config value was somehow empty at throw time.
        return (string) preg_replace('#/bot[^/]+/#', '/bot[REDACTED]/', $text);
    }
}
