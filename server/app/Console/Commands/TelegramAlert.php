<?php

namespace App\Console\Commands;

use App\Enums\TelegramEventType;
use App\Services\Telegram\Notifier;
use Illuminate\Console\Command;
use Throwable;

/**
 * Operational alert ingress for jobs that run OUTSIDE Laravel (Telegram
 * Business Notification Center §2 — backup failures).
 *
 * `deploy/scripts/backup.sh` (and any future cron-side job) calls this with
 * the failure text; the alert then rides the same durable outbox, throttle and
 * RBAC gating as every other staff notification. The notifier's throttle
 * window collapses a repeatedly failing cron job into one message per window
 * instead of a storm (§6). The message text is the caller's own report — this
 * command never invents a failure it did not receive.
 */
class TelegramAlert extends Command
{
    protected $signature = 'lumex:telegram-alert {--message= : The failure report to alert staff about}';

    protected $description = 'Send an operational Telegram alert (backup failures and similar)';

    public function __construct(
        protected Notifier $notifier,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $message = trim((string) $this->option('message'));

        if ($message === '') {
            $this->error('A --message is required.');

            return self::FAILURE;
        }

        try {
            $queued = $this->notifier->notify(
                TelegramEventType::BackupFailure,
                ['message' => mb_substr($message, 0, 500)],
                // Empty entity id: the global throttle window collapses a
                // repeatedly failing backup job into one alert per window.
                ['entityType' => 'backup', 'entityId' => ''],
            );
        } catch (Throwable $e) {
            $this->error("Alert failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->info($queued === 0
            ? 'Alert not queued (integration off, throttled, or no eligible recipients).'
            : "Queued {$queued} alert message(s).");

        return self::SUCCESS;
    }
}
