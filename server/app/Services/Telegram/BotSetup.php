<?php

namespace App\Services\Telegram;

use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\TelegramBinding;
use App\Models\TelegramSettings;
use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Throwable;

/**
 * Admin-panel bot setup (Dynamic Admin Configuration): the whole integration
 * can be configured from /admin/settings/telegram — no .env edit, no terminal.
 *
 * Every step is a REAL round trip through the Bot API and every state it
 * reports is the truth it observed:
 *
 *  - saveToken: validate the candidate with getMe BEFORE anything is stored
 *    (a working bot is never replaced by an invalid one), detect the bot's
 *    actual id/username/name, generate a cryptographically secure webhook
 *    secret, resolve the trusted public HTTPS URL, register the webhook with
 *    setWebhook and verify with getWebhookInfo. A local install with no public
 *    HTTPS URL stores the validated configuration and answers "awaiting
 *    public HTTPS URL" — localhost is never registered as a public webhook.
 *  - Bot replacement: the OLD bot's webhook is removed first (best effort),
 *    and when the bot IDENTITY changes every staff binding is revoked, because
 *    a chat linked to another bot cannot receive (or be trusted by) this one —
 *    staff must relink.
 *  - verify / reconnectWebhook / disconnect are the same honest discipline:
 *    report what Telegram actually says, never a simulated success.
 *
 * Secrets: the token and the webhook secret are encrypted at rest (Crypt /
 * APP_KEY). Nothing in this class returns, logs or audits a secret value —
 * audit metadata carries bot identity, source and posture only.
 */
final class BotSetup
{
    public function __construct(
        private readonly BotApi $bot,
        private readonly SettingsService $settings,
        private readonly Bindings $bindings,
    ) {}

    /**
     * Validate, store and (when possible) register a bot token.
     *
     * @return array<string, mixed> the honest post-save state
     */
    public function saveToken(string $token, User $actor): array
    {
        $token = trim($token);

        // Shape gate first: BotFather tokens are "<bot_id>:<secret>".
        if (preg_match('/^\d{6,}:[A-Za-z0-9_-]{30,}$/', $token) !== 1) {
            throw new ApiException(
                statusCode: 400,
                errorCode: 'INVALID_TOKEN_FORMAT',
                message: 'Bot token format is invalid — expected the "<bot id>:<secret>" value from BotFather.',
            );
        }

        $row = $this->settings->current();

        // 1. Validate against the REAL bot before anything is stored.
        try {
            $me = $this->bot->call('getMe', [], $token);
        } catch (TelegramApiException $e) {
            throw new ApiException(statusCode: 400, errorCode: 'INVALID_TOKEN', message: $e->getMessage());
        } catch (Throwable) {
            throw new ApiException(
                statusCode: 502,
                errorCode: 'TELEGRAM_UNREACHABLE',
                message: 'Telegram API is unreachable — the token was not saved. Try again.',
            );
        }

        $botId = (int) ($me['id'] ?? 0);

        if ($botId === 0) {
            throw new ApiException(statusCode: 400, errorCode: 'INVALID_TOKEN', message: 'Telegram did not return a usable bot identity.');
        }

        $username = mb_substr((string) ($me['username'] ?? ''), 0, 64);
        $name = mb_substr((string) ($me['first_name'] ?? ''), 0, 120);

        // 2. Replacement safety: old webhook cleanup + identity-change relink.
        $previousBotId = $row->bot_id !== null ? (int) $row->bot_id : null;
        $identityChanged = $previousBotId !== null && $previousBotId !== $botId;
        $revokedBindings = 0;

        if ($row->bot_token_cipher !== null) {
            try {
                $oldToken = Crypt::decryptString($row->bot_token_cipher);
                // Best effort: a dead old bot simply has nothing to clean up.
                $this->bot->call('deleteWebhook', ['drop_pending_updates' => false], $oldToken);
            } catch (Throwable) {
                // Never block the replacement on the old bot's availability.
            }
        }

        if ($identityChanged) {
            // Chats linked through the OLD identity are stale by definition —
            // revoke them so staff must relink through the new bot (§4 trust).
            $stale = TelegramBinding::query()->where('status', TelegramBinding::STATUS_ACTIVE)->get();

            foreach ($stale as $binding) {
                $this->bindings->revoke($binding, $actor);
                $revokedBindings++;
            }
        }

        // 3. Secure webhook secret + registration (or the honest local state).
        $secret = bin2hex(random_bytes(32)); // 64 hex chars, cryptographically secure
        $publicUrl = TelegramConfig::publicWebhookUrl();
        $webhookStatus = 'awaiting_url';
        $webhookError = null;
        $webhookVerifiedAt = null;

        if ($publicUrl !== null) {
            $webhookUrl = $publicUrl.'/api/v1/webhooks/telegram';

            try {
                $this->bot->call('setWebhook', ['url' => $webhookUrl, 'secret_token' => $secret], $token);
                $info = $this->bot->call('getWebhookInfo', [], $token);

                if (rtrim((string) ($info['url'] ?? ''), '/') === rtrim($webhookUrl, '/')) {
                    $webhookStatus = 'registered';
                    $webhookVerifiedAt = now();
                } else {
                    $webhookStatus = 'failed';
                    $webhookError = 'Telegram reports a different webhook URL after registration.';
                }
            } catch (TelegramApiException $e) {
                $webhookStatus = 'failed';
                $webhookError = mb_substr($e->getMessage(), 0, 500);
            } catch (Throwable) {
                $webhookStatus = 'failed';
                $webhookError = 'Webhook registration failed.';
            }
        } else {
            $webhookUrl = null;
        }

        // 4. Store — encrypted at rest, env fallback locked to this source.
        $row->forceFill([
            'bot_id' => $botId,
            'bot_username' => $username !== '' ? $username : null,
            'bot_name' => $name !== '' ? $name : null,
            'bot_token_cipher' => Crypt::encryptString($token),
            'webhook_secret_cipher' => Crypt::encryptString($secret),
            'webhook_url' => $webhookUrl,
            'webhook_status' => $webhookStatus,
            'webhook_last_error' => $webhookError,
            'webhook_verified_at' => $webhookVerifiedAt,
            'validation_status' => 'valid',
            'last_validation_error' => null,
            'validated_at' => now(),
            'credentials_source' => TelegramConfig::SOURCE_DATABASE,
            'credentials_set_at' => now(),
            'updated_by' => $actor->name,
            'updated_by_id' => $actor->id,
        ])->save();

        TelegramConfig::flush();

        // Audit WITHOUT any secret value — identity, source and posture only.
        AuditLogWrite::telegram(AuditEvent::TelegramCredentialsSaved, (string) $row->id, $actor, [
            'action' => 'token_saved',
            'botId' => $botId,
            'botUsername' => $username,
            'source' => 'admin_panel',
            'webhookStatus' => $webhookStatus,
            'identityChanged' => $identityChanged,
            'revokedBindings' => $revokedBindings,
        ]);

        return $this->statePayload($row->refresh());
    }

    /**
     * Re-run the real credential check (getMe) and refresh the webhook posture
     * from Telegram's own getWebhookInfo. An invalid credential is RECORDED as
     * invalid (the screen then shows "Invalid credentials") and reported as a
     * 502 — the failure is never hidden behind a success.
     *
     * @return array<string, mixed>
     */
    public function verify(User $actor): array
    {
        $row = $this->settings->current();

        if (TelegramConfig::botToken() === '') {
            throw new ApiException(statusCode: 400, errorCode: 'TELEGRAM_NOT_CONFIGURED', message: 'Telegram credentials are not configured');
        }

        try {
            $me = $this->bot->getMe();
        } catch (TelegramApiException $e) {
            $row->forceFill([
                'validation_status' => 'invalid',
                'last_validation_error' => mb_substr($e->getMessage(), 0, 500),
            ])->save();
            TelegramConfig::flush();

            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: $e->getMessage());
        } catch (Throwable) {
            $row->forceFill([
                'validation_status' => 'invalid',
                'last_validation_error' => 'Telegram API unreachable during verification.',
            ])->save();
            TelegramConfig::flush();

            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: 'Telegram API is unreachable.');
        }

        $botId = (int) ($me['id'] ?? 0);
        $updates = [
            'validation_status' => 'valid',
            'last_validation_error' => null,
            'validated_at' => now(),
        ];

        // Keep the stored identity in step with what Telegram actually reports.
        if ($botId > 0) {
            $updates['bot_id'] = $botId;
            $updates['bot_username'] = mb_substr((string) ($me['username'] ?? ''), 0, 64) ?: null;
            $updates['bot_name'] = mb_substr((string) ($me['first_name'] ?? ''), 0, 120) ?: null;
        }

        // Webhook posture from Telegram's own view.
        try {
            $info = $this->bot->getWebhookInfo();
            $registeredUrl = rtrim((string) ($info['url'] ?? ''), '/');

            if ($registeredUrl === '') {
                $updates['webhook_status'] = TelegramConfig::publicWebhookUrl() !== null ? 'failed' : 'awaiting_url';
                $updates['webhook_last_error'] = TelegramConfig::publicWebhookUrl() !== null
                    ? 'No webhook is registered on Telegram.'
                    : null;
            } else {
                $updates['webhook_status'] = 'registered';
                $updates['webhook_verified_at'] = now();
                $updates['webhook_last_error'] = isset($info['pending_error_message']) && $info['pending_error_message'] !== ''
                    ? mb_substr((string) $info['pending_error_message'], 0, 500)
                    : null;
            }
        } catch (Throwable) {
            // getWebhookInfo failing does not invalidate the credentials; the
            // token round trip above is the validation that matters.
        }

        $row->forceFill($updates)->save();
        TelegramConfig::flush();

        AuditLogWrite::telegram(AuditEvent::TelegramCredentialsSaved, (string) $row->id, $actor, [
            'action' => 'verified',
            'botId' => $botId,
            'validationStatus' => 'valid',
        ]);

        return $this->statePayload($row->refresh());
    }

    /**
     * Re-register the webhook (after a Telegram-side removal, a URL change or
     * a failed first attempt). Requires a public HTTPS URL — localhost is
     * never registered.
     *
     * @return array<string, mixed>
     */
    public function reconnectWebhook(User $actor): array
    {
        $row = $this->settings->current();

        if (TelegramConfig::botToken() === '') {
            throw new ApiException(statusCode: 400, errorCode: 'TELEGRAM_NOT_CONFIGURED', message: 'Telegram credentials are not configured');
        }

        $publicUrl = TelegramConfig::publicWebhookUrl();

        if ($publicUrl === null) {
            throw new ApiException(
                statusCode: 400,
                errorCode: 'NO_PUBLIC_URL',
                message: 'No public HTTPS URL is available — set LUMEX_TELEGRAM_PUBLIC_URL (or a public APP_URL) before registering the webhook.',
            );
        }

        $webhookUrl = $publicUrl.'/api/v1/webhooks/telegram';

        // The stored secret is what the webhook echoes; regenerate only when
        // none exists (e.g. a legacy env install that never had one).
        $secret = TelegramConfig::webhookSecret();

        if ($secret === '') {
            $secret = bin2hex(random_bytes(32));
            $row->webhook_secret_cipher = Crypt::encryptString($secret);
        }

        try {
            $this->bot->setWebhook($webhookUrl, $secret);
            $info = $this->bot->getWebhookInfo();

            if (rtrim((string) ($info['url'] ?? ''), '/') === rtrim($webhookUrl, '/')) {
                $row->forceFill([
                    'webhook_url' => $webhookUrl,
                    'webhook_status' => 'registered',
                    'webhook_last_error' => null,
                    'webhook_verified_at' => now(),
                    'updated_by' => $actor->name,
                    'updated_by_id' => $actor->id,
                ])->save();
            } else {
                $row->forceFill([
                    'webhook_url' => $webhookUrl,
                    'webhook_status' => 'failed',
                    'webhook_last_error' => 'Telegram reports a different webhook URL after registration.',
                    'updated_by' => $actor->name,
                    'updated_by_id' => $actor->id,
                ])->save();
            }
        } catch (TelegramApiException $e) {
            $row->forceFill([
                'webhook_url' => $webhookUrl,
                'webhook_status' => 'failed',
                'webhook_last_error' => mb_substr($e->getMessage(), 0, 500),
                'updated_by' => $actor->name,
                'updated_by_id' => $actor->id,
            ])->save();

            TelegramConfig::flush();

            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: $e->getMessage());
        } catch (Throwable) {
            $row->forceFill([
                'webhook_url' => $webhookUrl,
                'webhook_status' => 'failed',
                'webhook_last_error' => 'Webhook re-registration failed.',
                'updated_by' => $actor->name,
                'updated_by_id' => $actor->id,
            ])->save();

            TelegramConfig::flush();

            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: 'Webhook re-registration failed.');
        }

        TelegramConfig::flush();

        AuditLogWrite::telegram(AuditEvent::TelegramWebhookReconnected, (string) $row->id, $actor, [
            'webhookUrl' => $webhookUrl,
            'webhookStatus' => (string) $row->webhook_status,
        ]);

        return $this->statePayload($row->refresh());
    }

    /**
     * Disconnect the bot: remove the webhook (best effort), REVOKE every active
     * binding (the bot is gone — those chats must not stay linked to a bot this
     * install no longer speaks) and clear the stored credentials. The
     * `credentials_source = 'none'` marker locks the env fallback out, so a
     * leftover TELEGRAM_BOT_TOKEN can never silently reactivate the integration.
     *
     * @return array{disconnected: bool, revokedBindings: int}
     */
    public function disconnect(User $actor): array
    {
        $row = $this->settings->current();

        $token = TelegramConfig::botToken();

        if ($token !== '') {
            try {
                $this->bot->call('deleteWebhook', ['drop_pending_updates' => false], $token);
            } catch (Throwable) {
                // Best effort: Telegram-side cleanup must never block the
                // local disconnect, which is what actually stops deliveries.
            }
        }

        $active = TelegramBinding::query()->where('status', TelegramBinding::STATUS_ACTIVE)->get();
        $revoked = 0;

        foreach ($active as $binding) {
            $this->bindings->revoke($binding, $actor);
            $revoked++;
        }

        $row->forceFill([
            'bot_id' => null,
            'bot_username' => null,
            'bot_name' => null,
            'bot_token_cipher' => null,
            'webhook_secret_cipher' => null,
            'webhook_url' => null,
            'webhook_status' => null,
            'webhook_last_error' => null,
            'webhook_verified_at' => null,
            'validation_status' => null,
            'last_validation_error' => null,
            'validated_at' => null,
            'credentials_source' => TelegramConfig::SOURCE_NONE,
            'credentials_set_at' => now(),
            'updated_by' => $actor->name,
            'updated_by_id' => $actor->id,
        ])->save();

        TelegramConfig::flush();

        AuditLogWrite::telegram(AuditEvent::TelegramCredentialsDisconnected, (string) $row->id, $actor, [
            'revokedBindings' => $revoked,
            'hadCredentials' => $token !== '',
        ]);

        return ['disconnected' => true, 'revokedBindings' => $revoked];
    }

    /**
     * The honest integration state the admin screen renders — derived from the
     * real posture, never from a claim: an unverified bot is never
     * "connected". Shared by the status endpoint and every setup response so
     * the two can never disagree.
     *
     * @param  array<string, mixed>  $resolved
     */
    public static function integrationState(TelegramSettings $row, array $resolved): string
    {
        if ($resolved['botToken'] === '') {
            return 'notConfigured';
        }

        if ($row->validation_status === 'invalid') {
            return 'invalidCredentials';
        }

        if (! $row->enabled) {
            return 'disabled';
        }

        return match ((string) ($row->webhook_status ?? '')) {
            'registered' => 'connected',
            'failed' => 'webhookRegistrationFailed',
            'awaiting_url' => 'awaitingPublicHttpsUrl',
            default => TelegramConfig::publicWebhookUrl() !== null ? 'tokenValidated' : 'awaitingPublicHttpsUrl',
        };
    }

    /**
     * The credential/webhook slice of the admin status — safe metadata only.
     * No cipher, no token, no secret value ever leaves this method.
     *
     * @return array<string, mixed>
     */
    private function statePayload(TelegramSettings $row): array
    {
        $resolved = TelegramConfig::resolve();

        return [
            'credentialsPresent' => TelegramConfig::credentialsPresent(),
            'live' => TelegramConfig::isLive(),
            'enabled' => (bool) $row->enabled,
            'botId' => $row->bot_id !== null ? (int) $row->bot_id : null,
            'botUsername' => (string) ($row->bot_username ?? ''),
            'botName' => $row->bot_name !== null ? (string) $row->bot_name : null,
            'credentialsSource' => $row->credentials_source,
            'validationStatus' => (string) ($row->validation_status ?? 'unvalidated'),
            'lastValidationError' => $row->last_validation_error,
            'validatedAt' => $row->validated_at?->toIso8601String(),
            'webhookStatus' => (string) ($row->webhook_status ?? 'none'),
            'webhookUrl' => $row->webhook_url,
            'webhookLastError' => $row->webhook_last_error,
            'webhookVerifiedAt' => $row->webhook_verified_at?->toIso8601String(),
            'publicUrlAvailable' => TelegramConfig::publicWebhookUrl() !== null,
            'state' => self::integrationState($row, $resolved),
        ];
    }
}
