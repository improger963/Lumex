<?php

namespace App\Console\Commands;

use App\Enums\PostingJobStatus;
use App\Models\FinancialPostingJob;
use App\Services\Finance\Integration\FinancialPostingCoordinator;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Throwable;

/**
 * V8.2 Finance §04 — posting outbox sweep.
 *
 * The after-commit job is the fast path; this scheduler pass is the resilience net
 * that guarantees no committed posting intent is ever lost: it re-claims PENDING
 * rows whose backoff has elapsed and PROCESSING rows whose lease has expired (a
 * worker that died mid-post). The coordinator is idempotent, so re-processing is
 * always safe. It never repairs financial history — it only resolves intents the
 * domain layer already recorded.
 */
class ProcessFinancialPostings extends Command
{
    protected $signature = 'finance:process-postings {--limit= : Override the batch size}';

    protected $description = 'Resolve due and lease-expired durable financial posting intents';

    public function __construct(
        protected FinancialPostingCoordinator $coordinator,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $now = Carbon::now();
        $limit = (int) ($this->option('limit') ?: Config::get('lumex.finance.posting.sweep_batch', 200));

        $ids = FinancialPostingJob::query()
            ->whereIn('status', [PostingJobStatus::Pending->value, PostingJobStatus::Processing->value])
            ->where('available_at', '<=', $now)
            ->orderBy('available_at')
            ->limit($limit)
            ->pluck('id');

        if ($ids->isEmpty()) {
            $this->info('No financial posting intents due.');

            return self::SUCCESS;
        }

        $processed = 0;
        foreach ($ids as $id) {
            try {
                $this->coordinator->process((int) $id);
                $processed++;
            } catch (Throwable $e) {
                // The coordinator already parks failures; a throw here is a
                // transport-level surprise — log and keep the sweep going.
                $this->error("Posting job #{$id} sweep error: {$e->getMessage()}");
            }
        }

        $this->info("Swept {$processed} financial posting intent(s).");

        return self::SUCCESS;
    }
}
