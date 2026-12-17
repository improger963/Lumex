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
            $intent = $this->settledIntent($order);

            if ($intent === null) {
                throw new RuntimeException('no_captured_funds_for_refund');
            }

            $eligible = max(0, $intent->collected_minor - $intent->refunded_minor);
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
                'idempotency_key' => (string) ($data['idempotency_key'] ?? Str::uuid()),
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
     * @return array{success: bool, error: ?string, provider_ref: ?string}
     */
    public function executeRefund(Refund $refund, User $admin, string $executionMethod = 'manual_cash'): array
    {
        if (! in_array($executionMethod, self::EXECUTION_METHODS, true)) {
            return ['success' => false, 'error' => 'invalid_execution_method', 'provider_ref' => null];
        }

        if (! in_array($refund->status, ['pending_execution', 'processing'], true)) {
            return ['success' => false, 'error' => 'invalid_state_for_execution', 'provider_ref' => null];
        }

        $intent = $refund->intent;
        if ($intent === null) {
            return ['success' => false, 'error' => 'missing_payment_intent', 'provider_ref' => null];
        }

        $refund->update(['status' => 'processing', 'execution_method' => $executionMethod]);

        try {
            $providerRef = $executionMethod === 'provider'
                ? $this->executeProviderRefund($intent, $refund)
                : null;
        } catch (RuntimeException $e) {
            $refund->update([
                'status' => 'failed',
                'details' => array_merge($refund->details ?? [], ['failure_reason' => $e->getMessage()]),
            ]);

            Log::warning('Refund execution failed', [
                'refund_id' => $refund->id,
                'error' => $e->getMessage(),
            ]);

            return ['success' => false, 'error' => $e->getMessage(), 'provider_ref' => null];
        }

        return DB::transaction(function () use ($refund, $admin, $intent, $executionMethod, $providerRef) {
            // Append-only ledger entry — the authoritative settlement record (§14/§39).
            PaymentTransaction::create([
                'order_id' => $refund->order_id,
                'payment_intent_id' => $intent->id,
                'actor_id' => $admin->id,
                'actor_role' => 'admin',
                'type' => PaymentTransactionType::Refund->value,
                'amount_minor' => $refund->amount_minor,
                'currency' => $refund->currency,
                'status' => 'succeeded',
                'provider_ref' => $providerRef,
                'idempotency_key' => (string) Str::uuid(),
                'metadata' => [
                    'refund_id' => $refund->id,
                    'source' => $refund->source,
                    'execution_method' => $executionMethod,
                ],
            ]);

            $intent->refresh();
            $intent->refunded_minor += $refund->amount_minor;
            $intent->save();

            $refund->update([
                'status' => 'succeeded',
                'executed_by_id' => $admin->id,
                'executed_at' => now(),
                'execution_method' => $executionMethod,
                'provider_ref' => $providerRef,
            ]);

            $this->updateOrderPaymentStatus($intent);

            // V8.3.2 §2 — connect the executed refund to FinanceEngine (revenue /
            // advance reversal). Null-guarded so the engine still works standalone.
            $this->finance?->onRefundExecuted($refund, $admin);

            Log::info('Refund executed', [
                'refund_id' => $refund->id,
                'order_id' => $refund->order_id,
                'amount_minor' => $refund->amount_minor,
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
     * Get refundable amount for an order (§38): collected minus refunded of
     * the settled intent. Never exceeds eligible captured/collected funds.
     */
    public function getRefundableAmount(Order $order): int
    {
        $intent = $this->settledIntent($order);

        if ($intent === null) {
            return 0;
        }

        return max(0, $intent->collected_minor - $intent->refunded_minor);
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
     * immutable OrderItem snapshot. Mirrors ReturnEngine::calculateRefund math:
     * unit share × qty, proportional line/cart/tax shares by qty ratio,
     * clamped to the line total. Returns [] when no return request context.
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

            $orderedQty = max((float) $orderItem->quantity, 0.001);
            $ratio = min($qty / $orderedQty, 1.0);

            $allocations[] = [
                'order_item_id' => $orderItem->id,
                'quantity' => $qty,
                'unit_base_minor' => (int) $orderItem->unit_base_minor,
                'unit_applied_minor' => (int) round($orderItem->unit_applied_minor * $qty),
                'line_discount_minor' => (int) round($orderItem->line_discount_minor * $ratio),
                'cart_allocation_minor' => (int) round($orderItem->cart_allocation_minor * $ratio),
                'tax_alloc_minor' => (int) round($orderItem->tax_alloc_minor * $ratio),
                'line_total_minor' => max(0, min(
                    (int) round($orderItem->unit_applied_minor * $qty)
                        - (int) round($orderItem->line_discount_minor * $ratio)
                        - (int) round($orderItem->cart_allocation_minor * $ratio)
                        + (int) round($orderItem->tax_alloc_minor * $ratio),
                    (int) $orderItem->line_total_minor
                )),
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
