<?php

namespace App\Services\Returns;

use App\Enums\OrderPaymentStatus;
use App\Enums\PaymentTransactionType;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentIntent;
use App\Models\PaymentMethod;
use App\Models\PaymentTransaction;
use App\Models\Refund;
use App\Models\RefundAllocation;
use App\Models\ReturnRequest;
use App\Models\User;
use App\Services\Finance\Integration\ReceivableLedger;
use App\Services\Payments\PaymentEngine;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * V7 Centralized Refund Engine (§38-§40).
 *
 * One authoritative RefundEngine — supports full refunds, partial refunds,
 * multiple eligible refunds, provider-supported refunds (§40).
 *
 * A refund is an OBLIGATION, not settlement (§39). Creating/approving a refund
 * never proves money was sent back; execution requires explicit confirmation
 * and an authoritative ledger entry. Cumulative refunds never exceed eligible
 * captured/collected funds (§38). Refund amounts derive from immutable order
 * snapshots — never current prices (§32/§38).
 */
class RefundEngine
{
    /** @var list<string> Refund obligation sources (§39). */
    public const SOURCES = ['cancellation', 'customer_return', 'correction', 'overcollection', 'failed_delivery'];

    /** @var list<string> Execution paths (§40): provider refunds stay separate from manual. */
    public const EXECUTION_METHODS = ['provider', 'manual_cash', 'manual_bank'];

    public function __construct(
        protected PaymentEngine $paymentEngine,
        protected ?ReceivableLedger $finance = null,
    ) {}

    /**
     * Create a refund obligation (§39).
     * Sources: paid order cancellation, approved customer return, partial
     * fulfillment correction, payment overcollection, failed delivery resolution (§39).
     *
     * Audit F26 — eligibility subtracts OUTSTANDING obligations too: collected
     * funds are fenced by every refund already requested/approved/pending/
     * processing, so concurrent obligations can never over-commit the same
     * captured money. Audit F25-replay — a deterministic idempotency key
     * replays the existing obligation instead of dying on the unique index.
     *
     * @param  string  $source  one of self::SOURCES
     * @param  int  $amountMinor  refund amount in minor units (from snapshot math, §38)
     * @param  array  $data  ['return_request_id' => ?int, 'idempotency_key' => ?string, 'details' => ?array]
     */
    public function createObligation(
        Order $order,
        string $source,
        int $amountMinor,
        array $data = [],
        ?User $actor = null
    ): Refund {
        if (! in_array($source, self::SOURCES, true)) {
            throw new RuntimeException('invalid_refund_source');
        }

        if ($amountMinor <= 0) {
            throw new RuntimeException('invalid_refund_amount');
        }

        return DB::transaction(function () use ($order, $source, $amountMinor, $data, $actor) {
            // F25-replay — the caller's deterministic key replays cleanly.
            $idempotencyKey = (string) ($data['idempotency_key'] ?? Str::uuid());
            $existing = Refund::query()->where('idempotency_key', $idempotencyKey)->first();
            if ($existing !== null) {
                return $existing;
            }

            // F26 — lock the funds source so concurrent obligations serialise.
            /** @var PaymentIntent|null $intent */
            $intent = PaymentIntent::query()
                ->where('order_id', $order->id)
                ->whereIn('status', ['captured', 'authorized'])
                ->where('collected_minor', '>', 0)
                ->orderByRaw("CASE WHEN status = 'captured' THEN 0 ELSE 1 END")
                ->latest('id')
                ->lockForUpdate()
                ->first();

            if ($intent === null) {
                throw new RuntimeException('no_captured_funds_for_refund');
            }

            // F26 — every non-terminal obligation already reserves a claim on
            // the collected funds; only the free remainder is eligible.
            $reserved = (int) Refund::query()
                ->where('payment_intent_id', $intent->id)
                ->whereIn('status', ['requested', 'approved', 'pending_execution', 'processing'])
                ->sum('amount_minor');

            $eligible = max(0, (int) $intent->collected_minor - (int) $intent->refunded_minor - $reserved);
            if ($amountMinor > $eligible) {
                throw new RuntimeException('refund_exceeds_eligible_funds');
            }

            $returnRequestId = $data['return_request_id'] ?? null;

            $refund = Refund::create([
                'order_id' => $order->id,
                'payment_intent_id' => $intent->id,
                'return_request_id' => $returnRequestId,
                'source' => $source,
                'amount_minor' => $amountMinor,
                'currency' => $intent->currency,
                'status' => 'requested',
                'idempotency_key' => $idempotencyKey,
                'details' => $data['details'] ?? null,
            ]);

            // Item-level breakdown from the immutable order snapshot (§38).
            foreach ($this->buildAllocations($order, $returnRequestId) as $allocation) {
                RefundAllocation::create([
                    'refund_id' => $refund->id,
                    'order_item_id' => $allocation['order_item_id'],
                    'quantity' => $allocation['quantity'],
                    'unit_base_minor' => $allocation['unit_base_minor'],
                    'unit_applied_minor' => $allocation['unit_applied_minor'],
                    'line_discount_minor' => $allocation['line_discount_minor'],
                    'cart_allocation_minor' => $allocation['cart_allocation_minor'],
                    'tax_alloc_minor' => $allocation['tax_alloc_minor'],
                    'line_total_minor' => $allocation['line_total_minor'],
                    'snapshot' => $allocation['snapshot'] ?? null,
                ]);
            }

            Log::info('Refund obligation created', [
                'refund_id' => $refund->id,
                'order_id' => $order->id,
                'source' => $source,
                'amount_minor' => $amountMinor,
                'actor_id' => $actor?->id,
            ]);

            return $refund;
        });
    }

    /**
     * Approve a refund obligation (§39). Approval creates no money movement —
     * the obligation becomes pending_execution, nothing more.
     */
    public function approveRefund(Refund $refund, User $admin): Refund
    {
        if (! in_array($refund->status, ['requested', 'pending_execution'], true)) {
            throw new RuntimeException('invalid_state_for_approval');
        }

        return DB::transaction(function () use ($refund, $admin) {
            $refund->update([
                'status' => 'pending_execution',
                'approved_by_id' => $admin->id,
                'approved_at' => now(),
            ]);

            Log::info('Refund approved', [
                'refund_id' => $refund->id,
                'admin_id' => $admin->id,
            ]);

            return $refund->fresh();
        });
    }

    /**
     * Execute a refund (§40). Explicit confirmation required; provider refunds
     * and manual cash/bank never blur into one path (§40). The ledger entry is
     * the authoritative settlement record — the obligation alone is never proof (§39).
     *
     * Audit F27 — execution is claimed atomically BEFORE any provider work: a
     * CAS pending_execution→processing (persisting the execution method) means
     * two concurrent executions can never both move money. A 'processing'
     * refund with a PROVIDER method is never blindly re-called (the provider may
     * already hold the money) — it demands reconciliation; manual methods may
     * resume. Settlement itself is one locked transaction with a STABLE ledger
     * idempotency key and an atomic refunded-counter increment, so a replay of
     * an already-succeeded refund is an honest no-op success.
     *
     * @return array{success: bool, error: ?string, provider_ref: ?string}
     */
    public function executeRefund(Refund $refund, User $admin, string $executionMethod = 'manual_cash'): array
    {
        if (! in_array($executionMethod, self::EXECUTION_METHODS, true)) {
            return ['success' => false, 'error' => 'invalid_execution_method', 'provider_ref' => null];
        }

        // F27 — idempotent replay of a completed execution.
        $current = Refund::query()->whereKey($refund->id)->first();
        if ($current === null) {
            return ['success' => false, 'error' => 'refund_not_found', 'provider_ref' => null];
        }
        if ($current->status === 'succeeded') {
            return ['success' => true, 'error' => null, 'provider_ref' => $current->provider_ref];
        }

        if (! in_array($current->status, ['pending_execution', 'processing'], true)) {
            return ['success' => false, 'error' => 'invalid_state_for_execution', 'provider_ref' => null];
        }

        $intent = $current->intent;
        if ($intent === null) {
            return ['success' => false, 'error' => 'missing_payment_intent', 'provider_ref' => null];
        }

        // F27 — F27 claim: exactly one caller advances the refund to processing.
        $claimed = Refund::query()
            ->whereKey($current->id)
            ->where('status', $current->status)
            ->update([
                'status' => 'processing',
                'execution_method' => $executionMethod,
                'updated_at' => now(),
            ]);

        if ($claimed === 0) {
            return ['success' => false, 'error' => 'refund_not_claimable', 'provider_ref' => null];
        }

        // F27 — a provider refund already in flight is a reconciliation matter,
        // never a blind re-call (the provider may already hold the money).
        if ($current->status === 'processing' && $current->execution_method === 'provider' && $executionMethod === 'provider') {
            return ['success' => false, 'error' => 'provider_refund_reconciliation_required', 'provider_ref' => $current->provider_ref];
        }

        try {
            $providerRef = $executionMethod === 'provider'
                ? $this->executeProviderRefund($intent, $current)
                : null;
        } catch (RuntimeException $e) {
            Refund::query()->whereKey($current->id)->update([
                'status' => 'failed',
                'details' => array_merge($current->details ?? [], ['failure_reason' => $e->getMessage()]),
                'updated_at' => now(),
            ]);

            Log::warning('Refund execution failed', [
                'refund_id' => $current->id,
                'error' => $e->getMessage(),
            ]);

            return ['success' => false, 'error' => $e->getMessage(), 'provider_ref' => null];
        }

        return DB::transaction(function () use ($current, $admin, $intent, $executionMethod, $providerRef) {
            // F27 — lock both money rows; a concurrent settlement serialises.
            /** @var Refund $lockedRefund */
            $lockedRefund = Refund::query()->whereKey($current->id)->lockForUpdate()->firstOrFail();

            if ($lockedRefund->status === 'succeeded') {
                return ['success' => true, 'error' => null, 'provider_ref' => $lockedRefund->provider_ref];
            }

            /** @var PaymentIntent $lockedIntent */
            $lockedIntent = PaymentIntent::query()->whereKey($intent->id)->lockForUpdate()->firstOrFail();

            // F27 — revalidate against the LOCKED counters: cumulative refunds
            // can never exceed collected funds, even under concurrency.
            if ((int) $lockedIntent->refunded_minor + (int) $lockedRefund->amount_minor > (int) $lockedIntent->collected_minor) {
                throw new RuntimeException('refund_exceeds_collected_funds');
            }

            // F27 — STABLE ledger key: the settlement record exists exactly once.
            $ledgerKey = 'refund_execution:'.$lockedRefund->id;
            $alreadyBooked = PaymentTransaction::query()->where('idempotency_key', $ledgerKey)->exists();

            if (! $alreadyBooked) {
                // Append-only ledger entry — the authoritative settlement record (§14/§39).
                PaymentTransaction::create([
                    'order_id' => $lockedRefund->order_id,
                    'payment_intent_id' => $lockedIntent->id,
                    'actor_id' => $admin->id,
                    'actor_role' => 'admin',
                    'type' => PaymentTransactionType::Refund->value,
                    'amount_minor' => $lockedRefund->amount_minor,
                    'currency' => $lockedRefund->currency,
                    'status' => 'succeeded',
                    'provider_ref' => $providerRef,
                    'idempotency_key' => $ledgerKey,
                    'metadata' => [
                        'refund_id' => $lockedRefund->id,
                        'source' => $lockedRefund->source,
                        'execution_method' => $executionMethod,
                    ],
                ]);

                // F27 — atomic counter update under the row lock (no read-modify-write).
                $lockedIntent->increment('refunded_minor', (int) $lockedRefund->amount_minor);
            }

            $lockedRefund->update([
                'status' => 'succeeded',
                'executed_by_id' => $admin->id,
                'executed_at' => now(),
                'execution_method' => $executionMethod,
                'provider_ref' => $providerRef,
            ]);

            $this->updateOrderPaymentStatus($lockedIntent);

            // V8.3.2 §2 — connect the executed refund to FinanceEngine (revenue /
            // advance reversal). Null-guarded so the engine still works standalone.
            $this->finance?->onRefundExecuted($lockedRefund, $admin);

            Log::info('Refund executed', [
                'refund_id' => $lockedRefund->id,
                'order_id' => $lockedRefund->order_id,
                'amount_minor' => $lockedRefund->amount_minor,
                'execution_method' => $executionMethod,
                'admin_id' => $admin->id,
            ]);

            return ['success' => true, 'error' => null, 'provider_ref' => $providerRef];
        });
    }

    /**
     * Cancel a refund obligation (§39). Only before execution.
     */
    public function cancelRefund(Refund $refund, User $admin, string $reason = 'cancelled'): Refund
    {
        if (in_array($refund->status, ['processing', 'succeeded'], true)) {
            throw new RuntimeException('invalid_state_for_cancellation');
        }

        return DB::transaction(function () use ($refund, $admin, $reason) {
            $refund->update([
                'status' => 'cancelled',
                'details' => array_merge($refund->details ?? [], ['cancellation_reason' => mb_substr($reason, 0, 200)]),
            ]);

            Log::info('Refund cancelled', [
                'refund_id' => $refund->id,
                'admin_id' => $admin->id,
                'reason' => $reason,
            ]);

            return $refund->fresh();
        });
    }

    /**
     * Get refundable amount for an order (§38): collected minus refunded minus
     * outstanding obligations of the settled intent. Never exceeds eligible
     * captured/collected funds (audit F26 — open obligations fence the remainder).
     */
    public function getRefundableAmount(Order $order): int
    {
        $intent = $this->settledIntent($order);

        if ($intent === null) {
            return 0;
        }

        $reserved = (int) Refund::query()
            ->where('payment_intent_id', $intent->id)
            ->whereIn('status', ['requested', 'approved', 'pending_execution', 'processing'])
            ->sum('amount_minor');

        return max(0, (int) $intent->collected_minor - (int) $intent->refunded_minor - $reserved);
    }

    /**
     * Provider refund path (§40). Only providers declaring partial-refund
     * capability are eligible; unconfigured providers never silently succeed.
     */
    protected function executeProviderRefund(PaymentIntent $intent, Refund $refund): ?string
    {
        $method = PaymentMethod::query()->where('code', $intent->method_code)->first();
        $provider = $method !== null ? $this->paymentEngine->getProvider((string) $method->provider) : null;

        if ($provider === null || ! $provider->isConfigured()) {
            throw new RuntimeException('provider_refund_unavailable');
        }

        if (! ($provider->capabilities()['supports_partial_refunds'] ?? false)) {
            throw new RuntimeException('provider_refund_unsupported');
        }

        $result = $provider->requestRefund($intent, $refund->amount_minor, $refund->source);

        if (! ($result['success'] ?? false)) {
            throw new RuntimeException($result['error'] ?? 'provider_refund_failed');
        }

        return $result['provider_refund_ref'] ?? null;
    }

    /**
     * Update the order payment dimension after settlement (§15/§39). The order
     * is never auto-completed; only the payment dimension changes.
     */
    protected function updateOrderPaymentStatus(PaymentIntent $intent): void
    {
        $order = $intent->order;

        $order->payment_status = $intent->refunded_minor >= $intent->collected_minor
            ? OrderPaymentStatus::Refunded
            : OrderPaymentStatus::PartiallyRefunded;
        $order->save();

        Log::info('Order payment status updated after refund', [
            'order_id' => $order->id,
            'status' => $order->payment_status->value,
        ]);
    }

    /**
     * The settled intent for an order: any intent with collected funds,
     * preferring fully captured ones (§38).
     */
    protected function settledIntent(Order $order): ?PaymentIntent
    {
        return PaymentIntent::query()
            ->where('order_id', $order->id)
            ->whereIn('status', ['captured', 'authorized'])
            ->where('collected_minor', '>', 0)
            ->orderByRaw("CASE WHEN status = 'captured' THEN 0 ELSE 1 END")
            ->latest('id')
            ->first();
    }

    /**
     * Item-level allocation breakdown (§38), computed exclusively from the
     * immutable OrderItem snapshot via the shared {@see RefundAllocator} (audit
     * F24 — identical math to ReturnEngine::calculateRefund, so the obligation
     * breakdown can never diverge from the calculated refund amount).
     * Returns [] when no return request context.
     *
     * @return list<array<string, mixed>>
     */
    protected function buildAllocations(Order $order, ?int $returnRequestId): array
    {
        if ($returnRequestId === null) {
            return [];
        }

        $request = ReturnRequest::find($returnRequestId);
        if ($request === null || $request->order_id !== $order->id) {
            return [];
        }

        $orderItems = OrderItem::query()
            ->where('order_id', $order->id)
            ->get()
            ->keyBy('id');

        $allocations = [];

        foreach ($request->items()->get() as $item) {
            $orderItem = $orderItems->get($item->order_item_id);
            if ($orderItem === null) {
                continue;
            }

            $qty = (float) ($item->received_qty ?? $item->approved_qty ?? 0);
            if ($qty <= 0) {
                continue;
            }

            $share = RefundAllocator::breakdown($orderItem, $qty);

            $allocations[] = [
                'order_item_id' => $orderItem->id,
                'quantity' => $qty,
                'unit_base_minor' => (int) $orderItem->unit_base_minor,
                'unit_applied_minor' => $share['unit_share_minor'],
                'line_discount_minor' => (int) $orderItem->line_discount_minor,
                'cart_allocation_minor' => $share['cart_share_minor'],
                'tax_alloc_minor' => $share['tax_share_minor'],
                'line_total_minor' => $share['line_refund_minor'],
                'snapshot' => [
                    'order_item_id' => $orderItem->id,
                    'sku' => $orderItem->sku,
                    'name_hy' => $orderItem->name_hy,
                ],
            ];
        }

        return $allocations;
    }
}
