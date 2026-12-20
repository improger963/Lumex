<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Enums\PostingJobStatus;
use App\Enums\TelegramEventType;
use App\Exceptions\ApiException;
use App\Jobs\ProcessFinancialPostingJob;
use App\Models\FinancialPostingJob;
use App\Models\User;
use App\Services\Finance\FinanceEngine;
use App\Services\Finance\JournalPosting;
use App\Services\Telegram\Notifier;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * V8.2 Finance §04 — the durable posting spine.
 *
 * Two responsibilities, both decoupled from Reverb:
 *
 *  enqueue() writes a posting INTENT inside the caller's domain transaction
 *  (transactional outbox) and asks a queued job to resolve it after commit. If the
 *  commit succeeds the intent can never be lost, even if the process dies next.
 *
 *  process() resolves an intent into a balanced {@see JournalPosting}
 *  via {@see PostingRules} and posts it through the FinanceEngine. It is idempotent
 *  on the source event (the engine's posting receipt is the real guard) and
 *  retry-safe: a transient failure (e.g. a closed period, a not-yet-provisioned
 *  account) parks the job with exponential backoff; after max attempts it is
 *  marked failed for authorized reconciliation. A posting failure NEVER propagates
 *  back into the committed domain operation (§04 — no lost, no silently-discarded,
 *  no phantom events).
 */
final class FinancialPostingCoordinator
{
    public function __construct(
        private readonly PostingRules $rules,
        private readonly FinanceEngine $engine,
        private readonly Notifier $telegram,
    ) {}

    /**
     * Record a durable posting intent within the CURRENT transaction. Idempotent on
     * (source_domain, source_event_id): replaying a domain event returns the existing
     * intent and never enqueues twice.
     */
    public function enqueue(
        JournalSourceDomain $sourceDomain,
        FinancialPostingType $postingType,
        string $sourceEventId,
        array $payload,
        ?string $sourceRecordType = null,
        ?string $sourceRecordId = null,
        ?User $actor = null,
    ): FinancialPostingJob {
        /** @var FinancialPostingJob $job */
        $job = FinancialPostingJob::query()->firstOrNew([
            'source_domain' => $sourceDomain->value,
            'source_event_id' => $sourceEventId,
        ]);

        if ($job->exists) {
            return $job;
        }

        $job->fill([
            'posting_type' => $postingType->value,
            'source_record_type' => $sourceRecordType,
            'source_record_id' => $sourceRecordId,
            'payload' => $payload,
            'status' => PostingJobStatus::Pending->value,
            'attempts' => 0,
            'actor_id' => $actor?->id,
            'available_at' => Carbon::now(),
            'version' => 1,
        ]);
        $job->save();

        // Fast path: attempt right after the domain commit. The outbox row is the
        // durability guarantee; this dispatch is only a latency optimisation.
        ProcessFinancialPostingJob::dispatch($job->id);

        return $job;
    }

    /**
     * Resolve and post one intent. Safe to call repeatedly (queue retry, sweep,
     * manual replay) — terminal jobs no-op and the engine dedupes the source event.
     */
    public function process(int $jobId): void
    {
        /** @var FinancialPostingJob|null $job */
        $job = FinancialPostingJob::query()->with('actor')->find($jobId);

        if ($job === null || $job->status->isTerminal()) {
            return;
        }

        $now = Carbon::now();
        $job->status = PostingJobStatus::Processing;
        $job->attempts += 1;
        // Lease: a crashed worker's row becomes re-claimable once this passes.
        $job->available_at = $now->copy()->addSeconds($this->leaseSeconds());
        $job->save();

        try {
            $posting = $this->rules->build($job);
            $result = $this->engine->post($posting, $job->actor);

            $job->status = PostingJobStatus::Posted;
            $job->journal_entry_id = $result['entry']->id;
            $job->processed_at = Carbon::now();
            $job->last_error = null;
            $job->save();
        } catch (Throwable $e) {
            $this->recordFailure($job, $e);
        }
    }

    private function recordFailure(FinancialPostingJob $job, Throwable $e): void
    {
        $code = $e instanceof ApiException ? $e->errorCode : $e::class;
        $job->last_error = mb_substr($code.': '.$e->getMessage(), 0, 500);

        $max = (int) Config::get('lumex.finance.posting.max_attempts', 8);

        if ($job->attempts >= $max) {
            $job->status = PostingJobStatus::Failed;
            $job->available_at = Carbon::now();
        } else {
            $job->status = PostingJobStatus::Pending;
            $job->available_at = Carbon::now()->addSeconds($this->backoffSeconds($job->attempts));
        }

        $job->save();

        Log::warning('Financial posting attempt failed', [
            'posting_job_id' => $job->id,
            'posting_type' => $job->posting_type->value,
            'source_event_id' => $job->source_event_id,
            'attempts' => $job->attempts,
            'status' => $job->status->value,
            'error' => $job->last_error,
        ]);

        // A posting job that exhausted its retries is a CRITICAL financial
        // failure: alert finance-capable staff once per job (throttled +
        // idempotent in the notifier). Wrapped so an alerting glitch can never
        // interfere with the durable posting spine (§04/§6).
        if ($job->status === PostingJobStatus::Failed) {
            try {
                $this->telegram->notify(TelegramEventType::FinancePostingFailed, [
                    'postingType' => (string) $job->posting_type->value,
                    'sourceDomain' => (string) $job->source_domain->value,
                    'attempts' => (string) $job->attempts,
                    'lastError' => (string) ($job->last_error ?? ''),
                ], [
                    'entityType' => 'financial_posting_job',
                    'entityId' => (string) $job->id,
                ]);
            } catch (Throwable $e) {
                Log::warning('Telegram finance-posting alert failed', ['error' => $e->getMessage()]);
            }
        }
    }

    private function backoffSeconds(int $attempts): int
    {
        $base = (int) Config::get('lumex.finance.posting.backoff_base_seconds', 30);
        $cap = 3600;

        return min($cap, $base * (2 ** max(0, $attempts - 1)));
    }

    private function leaseSeconds(): int
    {
        return (int) Config::get('lumex.finance.posting.backoff_base_seconds', 30);
    }
}
