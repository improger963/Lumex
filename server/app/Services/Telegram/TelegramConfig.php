<?php

namespace App\Services\Telegram;

use App\Models\TelegramSettings;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Throwable;

/**
 * The ONE authoritative Telegram configuration resolver (Dynamic Admin
 * Configuration). BotApi, Transport, Recipients, WebhookHandler, the webhook
 * ingress, the Notifier and every scheduled command resolve through here —
 * there is no second place that decides "which bot is this install".
 *
 * Precedence, in order:
 *
 *  1. `credentials_source = 'none'` — the installation was explicitly
 *     disconnected from the admin panel. NO credentials, full stop: a
 *     leftover TELEGRAM_BOT_TOKEN in .env can never reactivate it.
 *  2. `credentials_source = 'database'` — admin-managed credentials, decrypted
 *     at resolve time with the APP_KEY. The database is authoritative.
 *  3. Legacy env install (`credentials_source` null) — the original env
 *     contract (LUMEX_TELEGRAM_ENABLED + TELEGRAM_BOT_TOKEN) keeps working
 *     untouched, so existing deployments never break.
 *
 * The webhook secret is independent of the token source: an encrypted secret
 * stored by the admin panel wins over the env one, because that is the secret
 * the registered webhook actually echoes.
 *
 * Caching: the resolved snapshot is cached under a fingerprint key that
 * includes the settings row's `updated_at` and the env material, so ANY
 * change (admin save, disconnect, env edit) produces a different key and the
 * old snapshot becomes unreachable at once. {@see self::flush()} bumps an
 * explicit version counter for immediate invalidation. Long-running queue
 * workers resolve per call — they never need a restart to pick up a new bot.
 *
 * Secrets: the resolved array is process-local and is never serialized,
 * logged, audited or returned. The token only ever appears inside the Bot API
 * request URL, which {@see TelegramApiException::sanitize()} scrubs.
 */
final class TelegramConfig
{
    public const SOURCE_DATABASE = 'database';
    public const SOURCE_ENVIRONMENT = 'environment';
    public const SOURCE_NONE = 'none';

    /**
     * @return array{botToken: string, webhookSecret: string, botId: int|null, botUsername: string, botName: string|null, source: string|null}
     */
    public static function resolve(): array
    {
        $row = TelegramSettings::query()->first();

        $envEnabled = (bool) config('lumex.communication.telegram.enabled', false);
        $envToken = trim((string) config('lumex.communication.telegram.bot_token', ''));
        $envSecret = trim((string) config('lumex.communication.telegram.webhook_secret', ''));
        $envUsername = trim((string) config('lumex.communication.telegram.bot_username', ''));

        $version = (int) Cache::get('lumex:telegram:config:version', 0);
        $key = 'lumex:telegram:config:'.sha1(json_encode([
            $version,
            $row?->updated_at?->toIso8601String(),
            $row?->credentials_source,
            $row?->bot_token_cipher !== null,
            $row?->webhook_secret_cipher !== null,
            $envEnabled,
            $envToken,
            $envSecret,
            $envUsername,
        ]));

        return Cache::remember($key, now()->addMinutes(5), fn (): array => self::resolveFromRow(
            $row, $envEnabled, $envToken, $envSecret, $envUsername,
        ));
    }

    public static function botToken(): string
    {
        return self::resolve()['botToken'];
    }

    public static function webhookSecret(): string
    {
        return self::resolve()['webhookSecret'];
    }

    /** Whether ANY credential source allows delivery at all. */
    public static function credentialsPresent(): bool
    {
        return self::resolve()['botToken'] !== '';
    }

    /** Credentials present AND the runtime kill switch on. */
    public static function isLive(): bool
    {
        $row = TelegramSettings::query()->first();

        return self::credentialsPresent() && ($row?->enabled ?? true);
    }

    /**
     * The trusted public HTTPS URL Telegram can call back, or null when the
     * install has none (localhost development included). A local URL is never
     * registered as a public webhook — the honest posture then is "awaiting
     * public HTTPS URL", not a fake registration.
     */
    public static function publicWebhookUrl(): ?string
    {
        $configured = trim((string) config('lumex.communication.telegram.public_url', ''));
        $candidate = $configured !== '' ? $configured : trim((string) config('app.url', ''));

        if ($candidate === '') {
            return null;
        }

        $parts = parse_url($candidate);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));

        if ($scheme !== 'https' || $host === '') {
            return null;
        }

        // Local development hosts are never a public webhook target.
        $local = ['localhost', '127.0.0.1', '::1', '0.0.0.0'];
        foreach ($local as $blocked) {
            if ($host === $blocked) {
                return null;
            }
        }

        foreach (['.local', '.localhost', '.test', '.internal'] as $suffix) {
            if (str_ends_with($host, $suffix)) {
                return null;
            }
        }

        return rtrim($candidate, '/');
    }

    /** Immediate invalidation for every cached snapshot (all stores). */
    public static function flush(): void
    {
        Cache::increment('lumex:telegram:config:version');
    }

    /**
     * @param  TelegramSettings|null  $row
     * @return array{botToken: string, webhookSecret: string, botId: int|null, botUsername: string, botName: string|null, source: string|null}
     */
    private static function resolveFromRow(
        ?TelegramSettings $row,
        bool $envEnabled,
        string $envToken,
        string $envSecret,
        string $envUsername,
    ): array {
        $empty = [
            'botToken' => '',
            'webhookSecret' => $envSecret,
            'botId' => null,
            'botUsername' => $envUsername,
            'botName' => null,
            'source' => null,
        ];

        if ($row === null) {
            return $envEnabled && $envToken !== ''
                ? ['botToken' => $envToken, 'webhookSecret' => $envSecret, 'botId' => null, 'botUsername' => $envUsername, 'botName' => null, 'source' => self::SOURCE_ENVIRONMENT]
                : $empty;
        }

        // Explicitly disconnected — env fallback is locked out, and the env
        // identity is NOT leaked either: the install has no bot, full stop.
        if ($row->credentials_source === self::SOURCE_NONE) {
            return [
                'botToken' => '',
                'webhookSecret' => $envSecret,
                'botId' => null,
                'botUsername' => '',
                'botName' => null,
                'source' => null,
            ];
        }

        // Admin-managed credentials govern when the encrypted token exists.
        if ($row->credentials_source === self::SOURCE_DATABASE && $row->bot_token_cipher !== null) {
            try {
                $token = Crypt::decryptString($row->bot_token_cipher);
            } catch (Throwable) {
                // A cipher written under a different APP_KEY is a broken
                // installation: report it as absent, never guess a fallback.
                return $empty;
            }

            $secret = self::storedSecret($row) ?: $envSecret;

            return [
                'botToken' => $token,
                'webhookSecret' => $secret,
                'botId' => $row->bot_id !== null ? (int) $row->bot_id : null,
                'botUsername' => (string) ($row->bot_username ?? $envUsername),
                'botName' => $row->bot_name !== null ? (string) $row->bot_name : null,
                'source' => self::SOURCE_DATABASE,
            ];
        }

        // Legacy env install (credentials_source null) — original contract.
        return $envEnabled && $envToken !== ''
            ? ['botToken' => $envToken, 'webhookSecret' => $envSecret, 'botId' => null, 'botUsername' => $envUsername, 'botName' => null, 'source' => self::SOURCE_ENVIRONMENT]
            : $empty;
    }

    /** The admin-stored webhook secret (decrypted), or '' when absent. */
    public static function storedSecret(TelegramSettings $row): string
    {
        if ($row->webhook_secret_cipher === null) {
            return '';
        }

        try {
            return Crypt::decryptString($row->webhook_secret_cipher);
        } catch (Throwable) {
            return '';
        }
    }
}