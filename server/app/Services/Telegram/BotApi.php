<?php

namespace App\Services\Telegram;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * The Telegram Bot API client (Telegram Business Notification Center §1/§6).
 *
 * The only class that speaks to api.telegram.org. Three properties keep it
 * inside the install's reliability rules:
 *
 *  - **Sanitized failures.** The token is part of every request URL, so no
 *    exception, log line or stored `error` may contain it — {@see
 *    TelegramApiException} scrubs at construction and this class never lets a
 *    raw HTTP exception escape.
 *  - **Bounded, honest retries.** A 429 is retried at most twice in-process
 *    honouring Telegram's own `retry_after` (capped at 10s); a network failure
 *    is retried once. Anything still failing is thrown — the outbox's own
 *    bounded retry curve takes it from there, so nothing is ever silently
 *    dropped and nothing is ever recorded as sent without acceptance.
 *  - **A local rate ceiling.** `max_messages_per_minute` caps outbound calls
 *    per minute before Telegram is even called, so a storm of enqueued rows
 *    degrades into outbox backoff instead of a flood of 429s.
 *
 * Credentials come from the ONE authoritative resolver ({@see TelegramConfig})
 * — admin-managed (encrypted) first, legacy env second, locked-out installs
 * never — resolved per call, so long-running queue workers pick up a replaced
 * bot without a restart. An explicit token override exists only for the
 * admin setup flow (validating a candidate token, cleaning up an old bot's
 * webhook before replacement).
 */
final class BotApi
{
    /** Cap for in-process waiting on Telegram's own retry_after hint. */
    private const MAX_RETRY_AFTER_SECONDS = 10;

    public function isReady(): bool
    {
        return $this->token() !== '';
    }

    /** @return array{id: int, username?: string, first_name?: string} */
    public function getMe(): array
    {
        return $this->call('getMe');
    }

    /** The live webhook registration as Telegram itself reports it. */
    public function getWebhookInfo(): array
    {
        return $this->call('getWebhookInfo');
    }

    /**
     * Deliver one plain-text message. Telegram has no HTML/markup requirement
     * here — copy is plain text by design, so no parse_mode is sent.
     *
     * @return array{message_id: int}|array the API's Message object (or empty on some edges)
     */
    public function sendMessage(string $chatId, string $text, ?string $replyTo = null): array
    {
        $payload = [
            'chat_id' => $chatId,
            'text' => mb_substr($text, 0, 4096),
            'disable_web_page_preview' => true,
        ];

        if ($replyTo !== null && $replyTo !== '') {
            $payload['reply_to_message_id'] = $replyTo;
        }

        return $this->call('sendMessage', $payload);
    }

    /**
     * Register the HTTPS webhook, carrying the shared secret so Telegram echoes
     * it back on every update (verified in {@see WebhookHandler}).
     */
    public function setWebhook(string $url, string $secretToken): array
    {
        return $this->call('setWebhook', [
            'url' => $url,
            'secret_token' => $secretToken,
        ]);
    }

    public function deleteWebhook(bool $dropPending = false): array
    {
        return $this->call('deleteWebhook', ['drop_pending_updates' => $dropPending]);
    }

    /**
     * One Bot API call with the bounded in-process retry described above.
     *
     * `$tokenOverride` exists ONLY for the admin setup flow: validating a
     * candidate token before it is stored, and cleaning up the OLD bot's
     * webhook during a replacement. It is never taken from a request payload
     * and never persisted in plaintext.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed> the `result` of the response
     */
    public function call(string $method, array $payload = [], ?string $tokenOverride = null): array
    {
        $token = $tokenOverride !== null && $tokenOverride !== ''
            ? $tokenOverride
            : $this->token();

        if ($token === '') {
            throw new TelegramApiException('Telegram integration is not configured: the bot token is absent.');
        }

        $this->throttle();

        $attempts = 0;

        while (true) {
            try {
                $response = Http::timeout(15)
                    ->acceptJson()
                    ->post($this->url($method, $token), $payload);
            } catch (Throwable $e) {
                if (++$attempts > 1) {
                    throw new TelegramApiException(
                        'Telegram API unreachable: '.TelegramApiException::sanitize($e->getMessage()),
                    );
                }

                usleep(500_000);

                continue;
            }

            $body = $response->json();
            $ok = is_array($body) && ($body['ok'] ?? false) === true;

            if ($ok) {
                $result = $body['result'] ?? [];

                return is_array($result) ? $result : [];
            }

            $code = (int) ($body['error_code'] ?? $response->status());
            $description = (string) ($body['description'] ?? 'Telegram API returned an error.');
            $retryAfter = isset($body['parameters']['retry_after'])
                ? (int) $body['parameters']['retry_after']
                : null;

            // 429 and 5xx are worth one more try; a 4xx (bad chat, bad token
            // shape) is terminal — retrying cannot fix it.
            $retryable = in_array($code, [429, 500, 502, 503, 504], true);

            if ($retryable && $attempts < 2) {
                $attempts++;
                $wait = $code === 429 && $retryAfter !== null
                    ? min($retryAfter, self::MAX_RETRY_AFTER_SECONDS)
                    : 2;
                sleep(max(1, $wait));

                continue;
            }

            throw new TelegramApiException($description, $code, $retryAfter);
        }
    }

    /**
     * The install's own rate ceiling: at most `max_messages_per_minute` calls
     * per rolling minute. Exceeding it throws — the caller (the outbox
     * transport) then backs off per its own curve instead of burning Telegram
     * goodwill or the retry budget.
     */
    private function throttle(): void
    {
        $max = max(1, (int) config('lumex.communication.telegram.max_messages_per_minute', 25));
        $window = now()->format('YmdHi');
        $key = "lumex:telegram:rate:{$window}";

        $hits = (int) Cache::increment($key);

        if ($hits === 1) {
            Cache::put($key, 1, now()->addMinute());
        }

        if ($hits > $max) {
            throw new TelegramApiException(
                "Telegram outbound rate ceiling reached ({$max}/min); the message will be retried.",
                429,
                60,
            );
        }
    }

    private function url(string $method, string $token): string
    {
        $base = (string) config('lumex.communication.telegram.api_url', 'https://api.telegram.org');

        return $base.'/bot'.$token.'/'.$method;
    }

    private function token(): string
    {
        return TelegramConfig::botToken();
    }
}
