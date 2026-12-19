<?php

namespace App\Console\Commands;

use App\Enums\PostingJobStatus;
use App\Models\ReceivableIntegrationJob;
use App\Services\Finance\Integration\ReceivableIntegrationQueue;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Throwable;

/**
 * Audit F35 — receivable integration outbox sweep.
 *
 * The after-commit job is the fast path; this scheduler pass is the resilience net
 * that guarantees no committed payment-capture intent is ever left unbooked: it
 * re-claims PENDING rows whose backoff has elapsed and PROCESSING rows whose lease
 * has expired (a worker that died mid-resolve). Resolution is idempotent (the
 * booking and terminal status commit atomically), so re-processing is always safe.
 */
class ProcessReceivableIntegrations extends Command
{
    protected $signature = 'finance:process-receivable-integrations {--limit= : Override the batch size}';

    protected $description = 'Resolve due and lease-expired durable receivable integration intents';

    public function __construct(
        protected ReceivableIntegrationQueue $queue,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $now = Carbon::now();
        $limit = (int) ($this->option('limit') ?: Config::get('lumex.finance.posting.sweep_batch', 200));

        $ids = ReceivableIntegrationJob::query()
            ->whereIn('status', [PostingJobStatus::Pending->value, PostingJobStatus::Processing->value])
            ->where('available_at', '<=', $now)
            ->orderBy('available_at')
            ->limit($limit)
            ->pluck('id');

        if ($ids->isEmpty()) {
            $this->info('No receivable integration intents due.');

            return self::SUCCESS;
        }

        $processed = 0;
        foreach ($ids as $id) {
            try {
                $this->queue->process((int) $id);
                $processed++;
            } catch (Throwable $e) {
                // The queue already parks failures; a throw here is a
                // transport-level surprise — log and keep the sweep going.
                $this->error("Receivable job #{$id} sweep error: {$e->getMessage()}");
            }
        }

        $this->info("Swept {$processed} receivable integration intent(s).");

        return self::SUCCESS;
    }
}
