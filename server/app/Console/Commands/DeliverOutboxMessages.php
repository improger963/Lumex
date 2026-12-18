<?php

namespace App\Console\Commands;

use App\Services\Communication\Outbox;
use Illuminate\Console\Command;
use Throwable;

/**
 * V9 §3 — outbox delivery sweep.
 *
 * Enqueue dispatches a delivery job on the after-commit path; this pass is the
 * resilience net for the rows that job never reached (worker down, queue stalled,
 * process killed mid-send). It only re-dispatches rows whose lease has elapsed, so a
 * message that is genuinely in flight is left alone and a message that was stranded is
 * sent once — the claim inside Outbox::deliver() is what makes the second hand-off
 * harmless.
 *
 * It never touches a `sent` or `failed` row. A parked failure takes a human decision
 * from the admin outbox, because deciding to keep trying an address that rejected mail
 * for four attempts is not something a cron job should do on its own.
 */
class DeliverOutboxMessages extends Command
{
    protected $signature = 'lumex:deliver-outbox {--limit= : Rows to hand to the queue}';

    protected $description = 'Dispatch due outbox messages for delivery';

    public function __construct(
        protected Outbox $outbox,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $limit = (int) ($this->option('limit') ?: 50);

        try {
            $dispatched = $this->outbox->drain($limit);
        } catch (Throwable $e) {
            $this->error("Outbox sweep failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->info($dispatched === 0
            ? 'No outbox messages due.'
            : "Handed {$dispatched} outbox message(s) to the queue.");

        return self::SUCCESS;
    }
}
