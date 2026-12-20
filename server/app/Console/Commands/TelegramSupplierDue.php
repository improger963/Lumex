<?php

namespace App\Console\Commands;

use App\Services\Telegram\SupplierDueMonitor;
use Illuminate\Console\Command;
use Throwable;

/**
 * Telegram Business Notification Center §2 — supplier payment deadline
 * alerts for payables due within the configured horizon.
 *
 * One alert per payable per due date: the idempotency suffix is the due date
 * and the notifier throttle collapses a same-day repeat sweep, so a daily run
 * never spams an open payable (§6).
 */
class TelegramSupplierDue extends Command
{
    protected $signature = 'lumex:telegram-supplier-due';

    protected $description = 'Queue Telegram alerts for upcoming supplier payment deadlines';

    public function __construct(
        protected SupplierDueMonitor $monitor,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        try {
            $queued = $this->monitor->sweep();
        } catch (Throwable $e) {
            $this->error("Supplier due sweep failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->info($queued === 0
            ? 'No supplier payment deadlines within the horizon.'
            : "Queued {$queued} supplier due message(s).");

        return self::SUCCESS;
    }
}
