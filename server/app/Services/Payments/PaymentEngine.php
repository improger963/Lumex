<?php

namespace App\Services\Payments;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Enums\OrderPaymentStatus;
use App\Enums\PaymentIntentStatus;
use App\Enums\PaymentTransactionType;
use App\Models\Order;
use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;
use App\Models\PaymentMethod;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Services\Finance\Integration\FinancialPostingCoordinator;
use App\Services\Finance\Integration\ReceivableIntegrationQueue;
use App\Services\Payments\Providers\PaymentProviderAdapter;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * V7 Centralized Payment Engine (§05-§17).
 *
 * One authoritative payment engine — never trust frontend-submitted payment
 * status or amounts (§05). Amounts originate from the immutable order commercial
 * snapshot (orders.total_minor). A browser redirect is never authoritative (§05).
 *
 * Centralizes: method eligibility, initiation, attempts, authorization, capture,
 * confirmation, failure, cancellation, expiration, reconciliation, refund
 * initiation (§05). Provider-specific logic lives in adapters (§07).
 */
class PaymentEngine
{
    /** @var array<string, PaymentProviderAdapter> */
    protected array $providers = [];

    /**
     * V8.2 §04 — the durable financial posting coordinator. Optional and lazily
     * resolved so the existing `new PaymentEngine` binding is undisturbed; a
     * captured payment records a posting intent inside its own transaction. When the
     * container is unavailable (or finance is not wired) it degrades to no-op so a
     * payment is never failed by a posting concern (§04: domain commits stand alone).
     */
    public function __construct(
        protected ?FinancialPostingCoordinator $postings = null,
        protected ?PaymentMethodResolver $paymentMethods = null,
    ) {}

    protected function postings(): ?FinancialPostingCoordinator
    {
        if ($this->postings === null && function_exists('app')) {
            $this->postings = app(FinancialPostingCoordinator::class);
        }

        return $this->postings;
    }

    /**
     * The owner-managed payment-method availability model (settings first, env
     * catalogue as fallback). Lazily resolved so the existing
     * `new PaymentEngine` binding stays undisturbed.
     */
    protected function paymentMethods(): ?PaymentMethodResolver
    {
        if ($this->paymentMethods === null && function_exists('app')) {
            $this->paymentMethods = app(PaymentMethodResolver::class);
        }

        return $this->paymentMethods;
    }

    public function registerProvider(PaymentProviderAdapter $provider): void
    {
        $this->providers[$provider->code()] = $provider;
    }

    public function getProvider(string $code): ?PaymentProviderAdapter
    {
        return $this->providers[$code] ?? null;
    }

    /** @return array<string, PaymentProviderAdapter> */
    public function getProviders(): array
    {
        return $this->providers;
    }

    /**
     * Eligible payment methods for an order (§05/§06).
     * Only operationally available methods are exposed; unconfigured providers stay hidden (§06).
     *
     * @return Collection<int, PaymentMethod>
     */
    public function eligibleMethods(Order $order, ?User $customer = null): Collection
    {
        return PaymentMethod::query()
            ->where('is_active', true)
            ->orderBy('display_order')
            ->get()
            ->filter(function (PaymentMethod $method) use ($order, $customer) {
                // The owner-managed availability model decides whether a method is
                // OFFERED at all; the catalogue row only carries its rules.
                $resolver = $this->paymentMethods();
                if ($resolver !== null && ! $resolver->isEnabled((string) $method->code)) {
                    return false;
                }

                $currencies = $method->currencies ?? [];
                if ($currencies !== [] && ! in_array($order->currency, $currencies, true)) {
                    return false;
                }

                if ($method->min_amount_minor !== null && $order->total_minor < $method->min_amount_minor) {
                    return false;
                }

                if ($method->max_amount_minor !== null && $order->total_minor > $method->max_amount_minor) {
                    return false;
                }

                $compatible = $method->compatible_delivery_methods ?? [];
                if ($compatible !== [] && $order->delivery_method !== null
                    && ! in_array($order->delivery_method, $compatible, true)) {
                    return false;
                }

                $eligibility = $method->customer_eligibility ?? [];
                if (isset($eligibility['roles']) && $customer !== null) {
                    $roles = array_column($customer->roles->toArray(), 'name');
                    if (array_diff($eligibility['roles'], $roles) !== []) {
                        return false;
                    }
                } elseif (isset($eligibility['roles']) && $customer === null) {
                    return false;
                }

                // Online methods require a configured provider (§06/§11).
                if ($method->isOnline()) {
                    $provider = $this->getProvider((string) $method->provider);
                    if ($provider === null || ! $provider->isConfigured()) {
                        return false;
                    }
                }

                return true;
            })->values();
    }

    /**
     * Initiate (or reuse) a payment intent for an order (§05/§12).
     * Amount comes from the immutable order snapshot (§05). The
     * (order_id, method_code) unique constraint guarantees one intent per pair.
     */
    public function initiatePayment(Order $order, string $methodCode, ?User $actor = null): PaymentIntent
    {
        $existing = PaymentIntent::query()
            ->where('order_id', $order->id)
            ->where('method_code', $methodCode)
            ->first();

        if ($existing !== null) {
            $status = PaymentIntentStatus::from($existing->status);

            if ($status === PaymentIntentStatus::Captured) {
                throw new RuntimeException('Order already fully collected for this method');
            }

            if (! $status->isTerminal()) {
                return $existing;
            }

            // Terminal non-captured intent (failed/cancelled/expired): the unique
            // (order_id, method_code) pair forces reuse — reset to a fresh cycle.
            $existing->update([
                'status' => PaymentIntentStatus::Created->value,
                'collected_minor' => 0,
                'amount_minor' => $order->total_minor,
                'expires_at' => now()->addHours((int) config('lumex.payments.expiration_hours', 24)),
                'idempotency_key' => (string) Str::uuid(),
            ]);

            return $existing->fresh();
        }

        return DB::transaction(function () use ($order, $methodCode) {
            return PaymentIntent::create([
                'order_id' => $order->id,
                'amount_minor' => $order->total_minor,
                'collected_minor' => 0,
                'refunded_minor' => 0,
                'currency' => $order->currency,
                'method_code' => $methodCode,
                'status' => PaymentIntentStatus::Created->value,
                'expires_at' => now()->addHours((int) config('lumex.payments.expiration_hours', 24)),
                'idempotency_key' => (string) Str::uuid(),
            ]);
        });
    }

    /**
     * Create a payment attempt (§12/§13). A failed attempt never creates a duplicate
     * order; duplicate successful collection is prevented by the aggregate outstanding
     * guard. F13/F15: attempt opening is serialized on the locked intent row —
     * at most one open (pending/authorized) attempt exists per intent, and a
     * partially collected intent may open its REMAINDER attempt while the
     * outstanding aggregate is still positive.
     */
    public function createAttempt(PaymentIntent $intent, ?User $actor = null): PaymentAttempt
    {
        return DB::transaction(function () use ($intent): PaymentAttempt {
            // F13 — consistent lock order and authoritative counters, never a
            // stale in-memory read.
            $locked = PaymentIntent::query()->lockForUpdate()->find($intent->id);

            if ($locked === null) {
                throw new RuntimeException('Payment intent not found');
            }

            // F15 — the only collection guard is the aggregate outstanding: a
            // captured-but-partial intent still owes its remainder.
            $outstanding = (int) $locked->amount_minor - (int) $locked->collected_minor;
            if ($outstanding <= 0) {
                throw new RuntimeException('Payment already collected for this intent');
            }

            // F13 — active-attempt invariant: opening a second attempt while one
            // is still open is what allowed overcollection through distinct attempts.
            $open = PaymentAttempt::query()
                ->where('payment_intent_id', $locked->id)
                ->whereIn('status', ['pending', 'authorized'])
                ->exists();

            if ($open) {
                throw new RuntimeException('An open payment attempt already exists for this intent');
            }

            $attempt = PaymentAttempt::create([
                'payment_intent_id' => $locked->id,
                'provider_code' => $locked->method_code,
                'amount_minor' => $outstanding,
                'status' => 'pending',
            ]);

            Log::info('Payment attempt created', [
                'intent_id' => $locked->id,
                'attempt_id' => $attempt->id,
                'amount_minor' => $attempt->amount_minor,
            ]);

            return $attempt;
        });
    }

    /**
     * Authorize a payment attempt (§05). Only providers declaring
     * authorization capability (§07).
     *
     * @return array{success: bool, provider_ref: ?string, error: ?string}
     */
    public function authorizePayment(PaymentAttempt $attempt, ?User $actor = null): array
    {
        $provider = $this->getProvider($attempt->provider_code ?? '');

        if ($provider === null) {
            return ['success' => false, 'provider_ref' => null, 'error' => 'provider_not_registered'];
        }

        if (! ($provider->capabilities()['supports_authorization'] ?? false)) {
            return ['success' => false, 'provider_ref' => null, 'error' => 'authorization_unsupported'];
        }

        $intent = $attempt->intent;
        $result = $provider->initialize($intent, ['attempt_id' => $attempt->id]);

        if (($result['status'] ?? '') !== 'authorized') {
            return [
                'success' => false,
                'provider_ref' => $result['provider_ref'] ?? null,
                'error' => $result['error'] ?? 'authorization_failed',
            ];
        }

        DB::transaction(function () use ($attempt, $result, $actor, $intent) {
            $attempt->update([
                'provider_ref' => $result['provider_ref'],
                'status' => 'authorized',
                'authorized_at' => now(),
            ]);

            // F13 — stable semantic ledger key: the authorization of THIS attempt
            // is one economic event, deduplicated by the unique ledger key.
            $this->recordTransaction($intent, $attempt, PaymentTransactionType::Authorization,
                $attempt->amount_minor, $result['provider_ref'], $actor,
                'authorization:attempt:'.$attempt->id);

            $this->transitionIntentStatus($intent, PaymentIntentStatus::Authorized, $actor, 'authorized');
        });

        return ['success' => true, 'provider_ref' => $result['provider_ref'], 'error' => null];
    }

    /**
     * Capture an authorized or pending attempt (§05). Capture is the only path
     * that moves the order toward Paid.
     *
     * F13 — capture is serialized and semantically idempotent: intent and attempt
     * are locked in a consistent order, the status is rechecked under the lock,
     * the aggregate outstanding funds are revalidated, the capture is claimed once
     * by CAS, and the ledger row carries a stable key derived from the attempt so
     * a replayed confirmation can never append a second economic record.
     *
     * @return array{success: bool, error: ?string}
     */
    public function capturePayment(PaymentAttempt $attempt, ?User $actor = null): array
    {
        if (! in_array($attempt->status, ['pending', 'authorized'], true)) {
            return ['success' => false, 'error' => 'attempt_not_captureable'];
        }

        return DB::transaction(function () use ($attempt, $actor): array {
            // F13 — consistent lock order: intent first, then attempt.
            $intent = PaymentIntent::query()->lockForUpdate()->find($attempt->payment_intent_id);
            $locked = PaymentAttempt::query()->lockForUpdate()->find($attempt->id);

            if ($intent === null || $locked === null) {
                return ['success' => false, 'error' => 'attempt_not_captureable'];
            }

            // F13 — authoritative status recheck under the lock (the pre-check
            // above only ever failed fast on a stale in-memory status).
            if (! in_array($locked->status, ['pending', 'authorized'], true)) {
                return ['success' => false, 'error' => 'attempt_not_captureable'];
            }

            // F13 — active-attempt invariant: no sibling attempt may be open.
            $sibling = PaymentAttempt::query()
                ->where('payment_intent_id', $intent->id)
                ->where('id', '!=', $locked->id)
                ->whereIn('status', ['pending', 'authorized'])
                ->exists();

            if ($sibling) {
                return ['success' => false, 'error' => 'another_attempt_active'];
            }

            // F13 — aggregate funds cap: a capture can never overcollect the intent.
            if ((int) $intent->collected_minor + (int) $locked->amount_minor > (int) $intent->amount_minor) {
                return ['success' => false, 'error' => 'capture_exceeds_outstanding'];
            }

            // F13 — claim the capture exactly once (CAS on the locked state).
            $claimed = PaymentAttempt::query()
                ->where('id', $locked->id)
                ->whereIn('status', ['pending', 'authorized'])
                ->update(['status' => 'captured', 'captured_at' => now()]);

            if ($claimed === 0) {
                return ['success' => false, 'error' => 'attempt_not_captureable'];
            }

            $txn = $this->recordTransaction(
                $intent,
                $locked,
                $this->transactionTypeForMethod($intent->method_code),
                (int) $locked->amount_minor,
                $locked->provider_ref,
                $actor,
                'capture:attempt:'.$locked->id
            );

            $this->settleCapturedAmount($intent, $locked, $actor);

            // V8.2 §07 — record the durable posting intent inside THIS transaction,
            // keyed on the immutable payment transaction id. The commit guarantees the
            // intent survives; resolution happens after commit and never affects the
            // payment itself. Receipt is posted to the customer advance — confirming a
            // payment is NOT revenue recognition (§05 / §07).
            $this->recordPaymentPosting($intent, $txn, $actor);

            // Keep the caller's model consistent with the committed capture.
            $attempt->refresh();

            return ['success' => true, 'error' => null];
        });
    }

    /**
     * Enqueue the payment-received posting intent (V8.2 §07) if the finance
     * integration is wired. Never throws into the payment path (§04).
     */
    protected function recordPaymentPosting(PaymentIntent $intent, PaymentTransaction $txn, ?User $actor): void
    {
        $coordinator = $this->postings();

        if ($coordinator === null || (int) $txn->amount_minor <= 0) {
            return;
        }

        $coordinator->enqueue(
            sourceDomain: JournalSourceDomain::Payment,
            postingType: FinancialPostingType::PaymentReceived,
            sourceEventId: 'payment_transaction:'.$txn->id,
            payload: [
                'amount_minor' => (int) $txn->amount_minor,
                'currency' => (string) $txn->currency,
                'payment_method' => (string) $intent->method_code,
                'order_id' => (int) $intent->order_id,
                'posted_at' => now()->toIso8601String(),
            ],
            sourceRecordType: 'payment_transaction',
            sourceRecordId: (string) $txn->id,
            actor: $actor,
        );

        // §05 / §06 — book the receipt against the order's receivable so revenue
        // recognition (before or after this payment) can settle it from the advance
        // pool. F35 — this is a DURABLE, idempotent integration intent keyed on the
        // immutable payment transaction: it commits atomically with the payment and
        // is resolved after commit with bounded retries and observable failures —
        // never a swallowed Throwable inside the capture path.
        app(ReceivableIntegrationQueue::class)->enqueuePaymentReceived(
            $txn,
            (int) $intent->order_id,
            (string) $txn->currency,
            $actor,
        );
    }

    /**
     * Confirm a payment (§05/§08/§09). Confirmation is explicit and authoritative —
     * never a browser redirect, never a frontend-submitted status. Cash collection
     * and bank transfer reconciliation both funnel through here.
     *
     * @return array{success: bool, error: ?string}
     */
    public function confirmPayment(PaymentAttempt $attempt, ?User $actor = null): array
    {
        if ($attempt->status === 'captured') {
            return ['success' => true, 'error' => null];
        }

        if (! in_array($attempt->status, ['pending', 'authorized'], true)) {
            return ['success' => false, 'error' => 'attempt_not_captureable'];
        }

        return $this->capturePayment($attempt, $actor);
    }

    /**
     * Mark an attempt failed (§05). Failure never touches fulfillment status.
     *
     * F14 — explicit transition matrix under lock: a captured attempt is an
     * economic fact and can never be relabelled failed (that would desynchronize
     * the ledger/intent and disarm the captured-attempt guard). Money corrections
     * go exclusively through refund/reversal/reconciliation workflows (§14).
     */
    public function failPayment(PaymentAttempt $attempt, string $reasonCode, ?User $actor = null): void
    {
        DB::transaction(function () use ($attempt, $reasonCode): void {
            $locked = PaymentAttempt::query()->lockForUpdate()->find($attempt->id);

            if ($locked === null) {
                throw new RuntimeException('Payment attempt not found');
            }

            if ($locked->status === 'captured') {
                throw new RuntimeException('Captured attempt cannot be marked failed; correct money through refund/reversal reconciliation');
            }

            if (in_array($locked->status, ['failed', 'cancelled'], true)) {
                return; // terminal no-op — an idempotent replay of a recorded failure
            }

            $locked->update([
                'status' => 'failed',
                'failure_reason_code' => Str::limit($reasonCode, 40, ''),
                'failed_at' => now(),
            ]);

            Log::warning('Payment attempt failed', [
                'intent_id' => $locked->payment_intent_id,
                'attempt_id' => $locked->id,
                'reason' => $reasonCode,
            ]);
        });
    }

    /**
     * Cancel a payment intent (§05). Pending/authorized attempts are cancelled
     * with it; captured money is never silently reversed — refunds handle that (§14).
     */
    public function cancelPaymentIntent(PaymentIntent $intent, ?User $actor = null, string $reason = ''): void
    {
        $status = PaymentIntentStatus::from($intent->status);
        if ($status->isTerminal() || $status === PaymentIntentStatus::Captured) {
            return;
        }

        DB::transaction(function () use ($intent, $actor, $reason): void {
            // F12/F13 — reload under the intent lock (consistent order) and recheck
            // terminality so a concurrent capture can never be cancelled underneath.
            $locked = PaymentIntent::query()->lockForUpdate()->find($intent->id);
            if ($locked === null) {
                return;
            }
            $lockedStatus = PaymentIntentStatus::from($locked->status);
            if ($lockedStatus->isTerminal() || $lockedStatus === PaymentIntentStatus::Captured) {
                return;
            }

            PaymentAttempt::query()
                ->where('payment_intent_id', $locked->id)
                ->whereIn('status', ['pending', 'authorized'])
                ->update(['status' => 'cancelled']);

            $this->transitionIntentStatus($locked, PaymentIntentStatus::Cancelled, $actor, $reason ?: 'cancelled');
        });

        Log::info('Payment intent cancelled', ['intent_id' => $intent->id, 'reason' => $reason]);
    }

    /**
     * Expire a payment intent (§17). Committed inventory reservations are NOT
     * touched here — only an authorized order transition releases them (§17).
     * Late successful payments are handled by reconciliation/refund obligations.
     */
    public function expirePaymentIntent(PaymentIntent $intent, ?User $actor = null): void
    {
        $status = PaymentIntentStatus::from($intent->status);
        if ($status->isTerminal() || $status === PaymentIntentStatus::Captured) {
            return;
        }

        DB::transaction(function () use ($intent, $actor): void {
            // F13 — reload under the intent lock so expiry never races a capture.
            $locked = PaymentIntent::query()->lockForUpdate()->find($intent->id);
            if ($locked === null) {
                return;
            }
            $lockedStatus = PaymentIntentStatus::from($locked->status);
            if ($lockedStatus->isTerminal() || $lockedStatus === PaymentIntentStatus::Captured) {
                return;
            }

            PaymentAttempt::query()
                ->where('payment_intent_id', $locked->id)
                ->whereIn('status', ['pending', 'authorized'])
                ->update(['status' => 'cancelled']);

            $this->transitionIntentStatus($locked, PaymentIntentStatus::Expired, $actor, 'expired');

            // Reflect expiry on the order payment dimension when still unpaid.
            $order = $locked->order;
            if ($order->payment_status === OrderPaymentStatus::Unpaid
                || $order->payment_status === OrderPaymentStatus::Pending) {
                $order->payment_status = OrderPaymentStatus::Expired;
                $order->save();
            }
        });

        Log::info('Payment intent expired', ['intent_id' => $intent->id]);
    }

    /**
     * Append an immutable ledger transaction (§14). Historical transactions are
     * never modified; mistakes are corrected via compensating transactions (§14).
     *
     * F13 — money-moving entries pass a STABLE semantic idempotency key derived
     * from the economic event (attempt), so the unique ledger key deduplicates a
     * replayed confirmation at the database level instead of minting a fresh UUID.
     */
    protected function recordTransaction(
        PaymentIntent $intent,
        PaymentAttempt $attempt,
        PaymentTransactionType $type,
        int $amountMinor,
        ?string $providerRef,
        ?User $actor,
        ?string $idempotencyKey = null
    ): PaymentTransaction {
        return PaymentTransaction::create([
            'order_id' => $intent->order_id,
            'payment_intent_id' => $intent->id,
            'payment_attempt_id' => $attempt->id,
            'actor_id' => $actor?->id,
            'actor_role' => $actor === null ? 'system' : (in_array('admin', $actor->roleNames(), true) ? 'admin' : 'customer'),
            'type' => $type->value,
            'amount_minor' => $amountMinor,
            'currency' => $intent->currency,
            'status' => 'succeeded',
            'provider_ref' => $providerRef,
            'idempotency_key' => $idempotencyKey ?? (string) Str::uuid(),
        ]);
    }

    /**
     * Update collected counters + intent/order payment dimensions after capture.
     * Fulfillment status is never overwritten (§13); the order is never auto-completed.
     *
     * F13 — the intent row is already locked by the caller; the counter is an
     * atomic SQL increment, never a read/add/save that can lose a concurrent bump.
     */
    protected function settleCapturedAmount(PaymentIntent $intent, PaymentAttempt $attempt, ?User $actor): void
    {
        $intent->increment('collected_minor', (int) $attempt->amount_minor);
        $intent->refresh();

        $fullyCollected = (int) $intent->collected_minor >= (int) $intent->amount_minor;
        $this->transitionIntentStatus(
            $intent,
            $fullyCollected ? PaymentIntentStatus::Captured : PaymentIntentStatus::Authorized,
            $actor,
            $fullyCollected ? 'captured' : 'partially_collected'
        );

        $order = $intent->order;
        $order->payment_status = $fullyCollected
            ? OrderPaymentStatus::Paid
            : OrderPaymentStatus::PartiallyPaid;
        $order->save();

        Log::info('Payment captured', [
            'order_id' => $order->id,
            'intent_id' => $intent->id,
            'collected_minor' => $intent->collected_minor,
            'fully_collected' => $fullyCollected,
        ]);
    }

    /**
     * Explicit lifecycle transition with validation (§13).
     */
    public function transitionIntentStatus(
        PaymentIntent $intent,
        PaymentIntentStatus $target,
        ?User $actor,
        string $reason = ''
    ): void {
        $current = PaymentIntentStatus::from($intent->status);

        if ($current === $target) {
            return;
        }

        if (! $current->canTransitionTo($target)) {
            throw new RuntimeException("Invalid payment intent transition: {$current->value} → {$target->value}");
        }

        $intent->status = $target->value;
        $intent->save();

        Log::info('Payment intent transitioned', [
            'intent_id' => $intent->id,
            'from' => $current->value,
            'to' => $target->value,
            'reason' => $reason,
        ]);
    }

    /**
     * Ledger transaction type per method (§14).
     */
    protected function transactionTypeForMethod(string $methodCode): PaymentTransactionType
    {
        return match ($methodCode) {
            'cash_on_delivery', 'cash_at_pickup' => PaymentTransactionType::CashCollection,
            'bank_transfer' => PaymentTransactionType::BankTransferConfirmation,
            default => PaymentTransactionType::Capture,
        };
    }

    /**
     * Reconciliation check (§16). Discrepancies are never silently resolved;
     * unresolved mismatches surface to authorized administrators (§16).
     *
     * @return array{balanced: bool, outstanding_minor: int, discrepancies: list<string>}
     */
    public function reconcilePayment(PaymentIntent $intent, ?User $actor = null): array
    {
        $expected = $intent->order->total_minor;
        $collected = $intent->collected_minor;
        $refunded = $intent->refunded_minor;
        $outstanding = $expected - $collected + $refunded;

        $discrepancies = [];

        if ($collected > $expected) {
            $discrepancies[] = 'overcollection';
        }
        if ($refunded > $collected) {
            $discrepancies[] = 'refund_exceeds_collected';
        }

        $duplicates = PaymentTransaction::query()
            ->where('payment_intent_id', $intent->id)
            ->whereIn('type', [
                PaymentTransactionType::Capture->value,
                PaymentTransactionType::CashCollection->value,
                PaymentTransactionType::BankTransferConfirmation->value,
            ])
            ->groupBy('idempotency_key')
            ->havingRaw('COUNT(*) > 1')
            ->count();

        if ($duplicates > 0) {
            $discrepancies[] = 'duplicate_transactions';
        }

        return [
            'balanced' => $outstanding === 0 && $discrepancies === [],
            'outstanding_minor' => $outstanding,
            'discrepancies' => $discrepancies,
        ];
    }

    /**
     * Intents past their expiry and still open (§17). Scheduler-driven.
     *
     * @return Collection<int, PaymentIntent>
     */
    public function findExpiredIntents(): Collection
    {
        return PaymentIntent::query()
            ->where('expires_at', '<', now())
            ->whereIn('status', [
                PaymentIntentStatus::Created->value,
                PaymentIntentStatus::Authorized->value,
            ])
            ->get();
    }
}
