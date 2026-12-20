<?php

namespace App\Console\Commands;

use App\Services\Telegram\BotApi;
use App\Services\Telegram\SettingsService;
use App\Services\Telegram\TelegramApiException;
use App\Services\Telegram\TelegramConfig;
use Illuminate\Console\Command;
use Throwable;

/**
 * Webhook registration for operators (Telegram Business Notification Center
 * §8 deployment).
 *
 * Registers (or removes) the HTTPS webhook on Telegram's side, carrying the
 * shared secret so every inbound update can be verified. The URL defaults to
 * this install's API origin plus the webhook route; an explicit --url is for
 * installs fronted by a different public hostname.
 *
 * Refuses to run without credentials or without a webhook secret — an
 * unverifiable webhook would be an unauthenticated ingress, which §4 forbids.
 *
 * Since Dynamic Admin Configuration this is the OPTIONAL legacy path: the
 * admin panel registers the webhook automatically when a token is saved, and
 * the secret comes from the same authoritative resolver.
 */
class TelegramWebhook extends Command
{
    protected $signature = 'lumex:telegram-webhook
                            {--url= : Public HTTPS webhook URL (defaults to APP_URL + /api/v1/webhooks/telegram)}
                            {--delete : Remove the webhook instead of registering it}';

    protected $description = 'Register or remove the Telegram webhook';

    public function __construct(
        protected BotApi $bot,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        if (! SettingsService::credentialsPresent()) {
            $this->error('Telegram credentials are not configured (admin panel or LUMEX_TELEGRAM_ENABLED + TELEGRAM_BOT_TOKEN).');

            return self::FAILURE;
        }

        $secret = TelegramConfig::webhookSecret();

        try {
            if ($this->option('delete')) {
                $this->bot->deleteWebhook();
                $this->info('Webhook removed.');

                return self::SUCCESS;
            }

            if ($secret === '') {
                $this->error('TELEGRAM_WEBHOOK_SECRET is not set — refusing to register an unverifiable webhook.');

                return self::FAILURE;
            }

            $url = trim((string) $this->option('url'));

            if ($url === '') {
                $url = rtrim((string) config('app.url'), '/').'/api/v1/webhooks/telegram';
            }

            if (! str_starts_with($url, 'https://')) {
                $this->error('The webhook URL must be HTTPS.');

                return self::FAILURE;
            }

            $this->bot->setWebhook($url, $secret);
            $this->info("Webhook registered: {$url}");

            return self::SUCCESS;
        } catch (TelegramApiException $e) {
            $this->error('Telegram API: '.$e->getMessage());

            return self::FAILURE;
        } catch (Throwable $e) {
            $this->error('Webhook registration failed.');

            return self::FAILURE;
        }
    }
}
