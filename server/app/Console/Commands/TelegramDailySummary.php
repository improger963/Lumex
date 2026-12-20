<?php

namespace App\Console\Commands;

use App\Services\Telegram\DailySummary;
use Illuminate\Console\Command;
use Throwable;

/**
 * Telegram Business Notification Center §7 — the daily commercial summary.
 *
 * Builds one message per eligible recipient from the authoritative business
 * records of a business-day window (the day before the run by default, or an
 * explicit --date). Idempotent per recipient per day: the outbox idempotency
 * key makes a second run for the same date a no-op, so the scheduler and a
 * manual re-run can never double-deliver (§6).
 */
class TelegramDailySummary extends Command
{
    protected $signature = 'lumex:telegram-daily-summary {--date= : Report a specific day (Y-m-d, business timezone) instead of yesterday}';

    protected $description = 'Queue the Telegram daily commercial summary';

    public function __construct(
        protected DailySummary $summary,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        try {
            $created = $this->summary->run($this->option('date'));
        } catch (Throwable $e) {
            $this->error("Daily summary failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->info($created === 0
            ? 'No daily summary queued (integration off, no eligible recipients, or already sent for this date).'
            : "Queued {$created} daily summary message(s).");

        return self::SUCCESS;
    }
}
