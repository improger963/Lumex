<?php

namespace App\Services\Finance\Integration;

use App\Enums\PostingJobStatus;
use App\Exceptions\ApiException;
use App\Jobs\ProcessReceivableIntegrationJob;
use App\Models\Order;
use App\Models\PaymentTransaction;
use App\Models\ReceivableIntegrationJob;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Audit F35 — the durable receivable integration spine.
 *
 * Same transactional-outbox discipline as {@see FinancialPostingCoordinator}, but
 * for OPERATIONAL receivable bookkeeping (the customer advance pool) instead of
 * journal postings:
 *
 *  enqueuePaymentReceived() writes the integration INTENT inside the payment's own
 *  DB transaction, keyed on the immutable payment transaction id. If the payment
 *  commit succeeds the intent can never be lost, even if the process dies next.
 *
 *  process() resolves an intent through {@see ReceivableLedger} AFTER commit. The
 *  ledger booking and the terminal job status commit in ONE transaction, so a crash
 *  mid-resolve replays cleanly (no doubled advance pool). Transient failures park
 *  the row with exponential backoff; after max attempts it is marked Failed for
 *  authorized reconciliation. An integration failure NEVER propagates back into
 *  the committed payment, and it is never silently swallowed either — every parked
 *  or failed row is logged and sweepable.
 */
final class ReceivableIntegrationQueue
{
    public function __construct(
        private readonly ReceivableLedger $ledger,
    ) {}

    /**
     * Record a durable receivable integration intent within the CURRENT transaction.
     * Idempotent on the source event (the immutable payment transaction id):
     * replaying a capture returns the existing intent and never books twice.
     */
    public function enqueuePaymentReceived(
        PaymentTransaction $txn,
        int $orderId,
        string $currency,
        ?User $actor = null,
    ): ReceivableIntegrationJob {
        $sourceEventId = 'payment_transaction:'.$txn->id.':receivable';

        /** @var ReceivableIntegrationJob $job */
        $job = ReceivableIntegrationJob::query()->firstOrNew([
            'kind' => 'payment_received',
            'source_event_id' => $sourceEventId,
        ]);

        if ($job->exists) {
            return $job;
        }

        $job->fill([
            'kind' => 'payment_received',
            'source_event_id' => $sourceEventId,
            'payload' => [
                'order_id' => $orderId,
                'amount_minor' => (int) $txn->amount_minor,
                'currency' => $currency,
            ],
            'status' => PostingJobStatus::Pending->value,
            'attempts' => 0,
            'actor_id' => $actor?->id,
            'available_at' => Carbon::now(),
            'version' => 1,
        ]);
        $job->save();

        // Fast path: resolve right after the payment commit. The outbox row is the
        // durability guarantee; this dispatch is only a latency optimisation.
        ProcessReceivableIntegrationJob::dispatch($job->id);

        return $job;
    }

    /**
     * Resolve one intent. Safe to call repeatedly (queue retry, sweep, manual
     * replay): terminal rows no-op, the CAS claim serialises concurrent workers,
     * and the booking + terminal status commit atomically.
     */
    public function process(int $jobId): void
    {
        /** @var ReceivableIntegrationJob|null $job */
        $job = ReceivableIntegrationJob::query()->with('actor')->find($jobId);

        if ($job === null || $job->status->isTerminal()) {
            return;
        }

        // CAS claim: only one worker advances the row; losers silently back off.
        $claimed = ReceivableIntegrationJob::query()
            ->whereKey($jobId)
            ->where('status', $job->status->value)
            ->update([
                'status' => PostingJobStatus::Processing->value,
                'attempts' => $job->attempts + 1,
                'available_at' => Carbon::now()->addSeconds($this->leaseSeconds()),
                'updated_at' => Carbon::now(),
            ]);

        if ($claimed === 0) {
            return;
        }

        /** @var ReceivableIntegrationJob $fresh */
        $fresh = ReceivableIntegrationJob::query()->with('actor')->find($jobId);

        try {
            // Booking AND terminal status in one transaction: a crash before commit
            // leaves nothing behind, so the sweep replay is always clean.
            $terminal = DB::transaction(function () use ($fresh): PostingJobStatus {
                $status = $this->resolve($fresh);
                ReceivableIntegrationJob::query()->whereKey($fresh->id)->update([
                    'status' => $status->value,
                    'processed_at' => Carbon::now(),
                    'last_error' => null,
                    'updated_at' => Carbon::now(),
                ]);

                return $status;
            });

            Log::info('Receivable integration resolved', [
                'job_id' => $fresh->id,
                'kind' => $fresh->kind,
                'source_event_id' => $fresh->source_event_id,
                'status' => $terminal->value,
            ]);
        } catch (Throwable $e) {
            $this->recordFailure($fresh, $e);
        }
    }

    /**
     * Resolve the intent through the authoritative ledger. Returns the terminal
     * status the caller should stamp (the booking itself already committed inside
     * the surrounding transaction).
     */
    private function resolve(ReceivableIntegrationJob $job): PostingJobStatus
    {
        $payload = (array) $job->payload;

        if ($job->kind === 'payment_received') {
            /** @var Order|null $order */
            $order = Order::query()->find($payload['order_id'] ?? null);
            if ($order === null) {
                // The order vanished between capture and resolution — there is
                // nothing to book; expose it as ignored rather than fabricating.
                return PostingJobStatus::Ignored;
            }

            $this->ledger->onPaymentReceived(
                $order,
                (int) ($payload['amount_minor'] ?? 0),
                (string) ($payload['currency'] ?? 'AMD'),
                $job->actor,
            );

            return PostingJobStatus::Posted;
        }

        return PostingJobStatus::Ignored;
    }

    private function recordFailure(ReceivableIntegrationJob $job, Throwable $e): void
    {
        $code = $e instanceof ApiException ? $e->errorCode : $e::class;
        $lastError = mb_substr($code.': '.$e->getMessage(), 0, 500);

        $max = (int) Config::get('lumex.finance.posting.max_attempts', 8);

        $attempts = (int) $job->attempts;
        $terminal = $attempts >= $max;

        ReceivableIntegrationJob::query()->whereKey($job->id)->update([
            'status' => $terminal ? PostingJobStatus::Failed->value : PostingJobStatus::Pending->value,
            'last_error' => $lastError,
            'available_at' => $terminal
                ? Carbon::now()
                : Carbon::now()->addSeconds($this->backoffSeconds($attempts)),
            'updated_at' => Carbon::now(),
        ]);

        Log::warning('Receivable integration attempt failed', [
            'job_id' => $job->id,
            'kind' => $job->kind,
            'source_event_id' => $job->source_event_id,
            'attempts' => $attempts,
            'status' => $terminal ? PostingJobStatus::Failed->value : PostingJobStatus::Pending->value,
            'error' => $lastError,
        ]);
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
