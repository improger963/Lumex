<?php

namespace App\Console\Commands;

use App\Services\Telegram\StockMonitor;
use Illuminate\Console\Command;
use Throwable;

/**
 * Telegram Business Notification Center §2 — low-stock / out-of-stock
 * transition alerts.
 *
 * The sweep is transition-based: a balance is only noticed when it CHANGES
 * state (ok → low → out), and the notifier's throttle window collapses a
 * repeated sweep of the same state into one message (§6). Safe to run on any
 * cadence; overlapping runs send nothing twice.
 */
class TelegramStockAlerts extends Command
{
    protected $signature = 'lumex:telegram-stock-alerts';

    protected $description = 'Queue Telegram alerts for stock state transitions';

    public function __construct(
        protected StockMonitor $monitor,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        try {
            $queued = $this->monitor->sweep();
        } catch (Throwable $e) {
            $this->error("Stock alert sweep failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->info($queued === 0
            ? 'No stock transitions to alert.'
            : "Queued {$queued} stock alert message(s).");

        return self::SUCCESS;
    }
}
