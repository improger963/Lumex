<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Models\CustomerReceivable;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * V8.2 Finance §04 / §05 / §06 / §07 / §08 — the customer revenue-cycle ledger.
 *
 * It is the single place that turns order fulfilment and payment facts into durable
 * posting INTENTS, using exact integer minor-unit arithmetic over the IMMUTABLE order
 * commercial snapshots and ORIGINAL inventory-issue cost. It owns no ledger logic:
 * the FinanceEngine still validates balance / period / idempotency (§06). It never
 * fabricates — every posting derives from an authoritative source record.
 *
 * Recognition policy (documented, operational — NOT a statutory claim):
 *  - Revenue is recognised at the TRANSFER-OF-CONTROL boundary (fulfilment), never at
 *    order creation and never merely because a payment arrived (§04 / §05).
 *  - Partial fulfilment is supported at LINE granularity via cumulative high-water
 *    marks on the receivable: each fulfilment posts only the INCREMENT, so replaying a
 *    fulfilment (or a retried job) never double-posts.
 *  - A confirmed payment first lands in the customer-advance liability (the
 *    payment_received rule). Once revenue is recognised, received advances are applied
 *    against the receivable here — settlement, not new cash and not revenue (§06 / §07).
 *  - COGS uses only known historical issue cost; a zero/unknown cost is NEVER
 *    substituted, so an uncosted line simply does not post COGS (exposed, not faked §08).
 */
final class ReceivableLedger
{
    public function __construct(
        private readonly FinancialPostingCoordinator $coordinator,
    ) {}

    /**
     * A confirmed payment for this order increases the advance pool available to
     * settle its (future) receivable. Call inside the payment's DB transaction.
     */
    public function onPaymentReceived(Order $order, int $amountMinor, string $currency, ?User $actor): void
    {
        if ($amountMinor <= 0) {
            return;
        }

        DB::transaction(function () use ($order, $amountMinor, $currency, $actor): void {
            $receivable = $this->lock($order, $currency);
            $receivable->advanced_minor += $amountMinor;
            $receivable->save();

            $this->allocate($receivable, $actor);
        });
    }

    /**
     * A fulfilment of this order recognised transfer of control. Recognise the
     * incremental revenue + COGS and settle any received advance against the AR.
     * Call inside the fulfilment's DB transaction, passing the ORIGINAL issue cost
     * recognised by THIS fulfilment (already summed from authoritative movements).
     */
    public function onFulfilled(Order $order, int $issuedCostMinor, ?User $actor): void
    {
        /** @var Order $fresh */
        $fresh = Order::query()->with('items')->whereKey($order->getKey())->first();
        if ($fresh === null) {
            return;
        }

        DB::transaction(function () use ($fresh, $issuedCostMinor, $actor): void {
            $receivable = $this->lock($fresh, (string) $fresh->currency);

            [$merch, $tax, $delivery] = $this->cumulativeRevenue($fresh);
            $total = $merch + $tax + $delivery;

            $dMerch = $merch - $receivable->merchandise_minor;
            $dTax = $tax - $receivable->tax_minor;
            $dDelivery = $delivery - $receivable->delivery_minor;
            $dTotal = $total - $receivable->recognized_minor;

            // §04 revenue recognition — post only the earned increment.
            if ($dTotal > 0 && ($dMerch + $dTax + $dDelivery) === $dTotal) {
                $receivable->recognized_minor = $total;
                $receivable->merchandise_minor = $merch;
                $receivable->tax_minor = $tax;
                $receivable->delivery_minor = $delivery;

                $this->coordinator->enqueue(
                    sourceDomain: JournalSourceDomain::Order,
                    postingType: FinancialPostingType::SaleRevenueRecognized,
                    sourceEventId: 'order:'.$fresh->id.':revenue:'.$total,
                    payload: [
                        'merchandise_minor' => $dMerch,
                        'delivery_minor' => $dDelivery,
                        'tax_minor' => $dTax,
                        'receivable_minor' => $dTotal,
                        'currency' => (string) $fresh->currency,
                        'order_number' => $fresh->order_number,
                        'posted_at' => now()->toIso8601String(),
                    ],
                    sourceRecordType: 'order',
                    sourceRecordId: (string) $fresh->id,
                    actor: $actor,
                );

                $receivable->save();
            }

            // §08 COGS — post only the known-cost increment, never a zero substitute.
            $cogs = max(0, $issuedCostMinor);
            if ($cogs > 0) {
                $newCogs = $receivable->cogs_minor + $cogs;

                $this->coordinator->enqueue(
                    sourceDomain: JournalSourceDomain::Order,
                    postingType: FinancialPostingType::CostOfGoodsSoldRecognized,
                    sourceEventId: 'order:'.$fresh->id.':cogs:'.$newCogs,
                    payload: [
                        'cost_minor' => $cogs,
                        'currency' => (string) $fresh->currency,
                        'order_number' => $fresh->order_number,
                        'posted_at' => now()->toIso8601String(),
                    ],
                    sourceRecordType: 'order',
                    sourceRecordId: (string) $fresh->id,
                    actor: $actor,
                );

                $receivable->cogs_minor = $newCogs;
                $receivable->save();
            }

            $this->allocate($receivable, $actor);
        });
    }

    /**
     * V8.3.2 §2 — an EXECUTED refund settles real money back to the customer. Only
     * the part of the refund that maps to RECOGNISED revenue reverses revenue; the
     * remainder (paid-but-never-fulfilled) unwinds the customer-advance liability.
     * Call inside the refund execution transaction. Replay-safe: the cumulative
     * refunded high-water mark caps how much revenue can ever be reversed.
     *
     * Settlement mapping (documented boundary): manual_cash reverses from the cash
     * leaf; everything else (manual_bank, provider rails) from the bank leaf.
     */
    public function onRefundExecuted(Refund $refund, ?User $actor): void
    {
        $amount = (int) $refund->amount_minor;
        if ($amount <= 0 || $refund->order_id === null) {
            return;
        }

        DB::transaction(function () use ($refund, $amount, $actor): void {
            /** @var Order $order */
            $order = Order::query()->with('items')->whereKey($refund->order_id)->firstOrFail();
            $receivable = $this->lock($order, (string) $order->currency);

            $reversible = max(0, $receivable->recognized_minor - $receivable->refunded_minor);
            $revenuePart = min($amount, $reversible);
            $advancePart = $amount - $revenuePart;

            // Split the reversal at the receivable's own recognised mix; merchandise
            // absorbs the rounding residual so the parts sum exactly (§06 balance).
            $merch = 0;
            $delivery = 0;
            $tax = 0;
            if ($revenuePart > 0 && $receivable->recognized_minor > 0) {
                $rec = $receivable->recognized_minor;
                $merch = (int) round($revenuePart * $receivable->merchandise_minor / $rec);
                $delivery = (int) round($revenuePart * $receivable->delivery_minor / $rec);
                $tax = (int) round($revenuePart * $receivable->tax_minor / $rec);
                $over = $merch + $delivery + $tax - $revenuePart;
                if ($over > 0) {
                    $merch = max(0, $merch - $over);
                } elseif ($over < 0) {
                    $merch += -$over;
                }
            }

            $settlement = $refund->execution_method === 'manual_cash' ? 'cash' : 'bank';

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::Refund,
                postingType: FinancialPostingType::CustomerRefundIssued,
                sourceEventId: 'refund:'.$refund->id.':executed',
                payload: [
                    'amount_minor' => $amount,
                    'merchandise_minor' => $merch,
                    'delivery_minor' => $delivery,
                    'tax_minor' => $tax,
                    'advance_minor' => $advancePart,
                    'settlement_account_key' => $settlement,
                    'currency' => (string) $refund->currency,
                    'refund_number' => $refund->uuid,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'refund',
                sourceRecordId: (string) $refund->id,
                actor: $actor,
            );

            $receivable->refunded_minor += $revenuePart;

            // Audit F29 — the advance part of an executed refund unwinds the
            // customer-advance pool: money that was received but never earned
            // must leave the pool, or the next recognition would settle phantom
            // advances. Guarded at zero — the pool can never go negative.
            if ($advancePart > 0) {
                $receivable->advanced_minor = max(0, $receivable->advanced_minor - $advancePart);
            }

            $receivable->version = (int) $receivable->version + 1;
            $receivable->save();
        });
    }

    /**
     * V8.3.2 §2 — resellable returned goods went back on the shelf at their ORIGINAL
     * issue cost (InventoryEngine CustomerReturn). Reverse exactly that COGS.
     * Call inside the restock transaction with the summed historical cost; a zero
     * (unknown) cost posts nothing rather than fabricating one (§08).
     *
     * Audit F30 — the caller passes a STABLE per-disposition operation key used
     * as the posting source event: keying the reversal on a running cost total
     * collided whenever two restock batches reached the same cumulative amount,
     * silently dropping one reversal. Per-disposition keys are unique forever.
     */
    public function onReturnRestocked(ReturnRequest $request, int $restockCostMinor, ?User $actor, string $operationKey): void
    {
        if ($restockCostMinor <= 0) {
            return;
        }

        $this->coordinator->enqueue(
            sourceDomain: JournalSourceDomain::Return,
            postingType: FinancialPostingType::CustomerReturnRestocked,
            sourceEventId: $operationKey,
            payload: [
                'cost_minor' => $restockCostMinor,
                'currency' => 'AMD',
                'rma_number' => $request->rma_number ?? (string) $request->id,
                'posted_at' => now()->toIso8601String(),
            ],
            sourceRecordType: 'return_request',
            sourceRecordId: (string) $request->id,
            actor: $actor,
        );
    }

    /**
     * §06 / §07 — apply received advance against the recognised receivable, up to the
     * outstanding amount. Idempotent via a high-water source event id. Assumes the
     * caller already holds the receivable row lock.
     */
    private function allocate(CustomerReceivable $receivable, ?User $actor): void
    {
        $available = $receivable->availableAdvanceMinor();
        $outstanding = $receivable->outstandingMinor();
        $apply = min($available, $outstanding);

        if ($apply <= 0) {
            return;
        }

        $newAllocated = $receivable->allocated_minor + $apply;

        $this->coordinator->enqueue(
            sourceDomain: JournalSourceDomain::Payment,
            postingType: FinancialPostingType::CustomerAdvanceAllocated,
            sourceEventId: 'order:'.$receivable->order_id.':allocation:'.$newAllocated,
            payload: [
                'amount_minor' => $apply,
                'currency' => $receivable->currency,
                'order_number' => $receivable->order_number,
                'posted_at' => now()->toIso8601String(),
            ],
            sourceRecordType: 'customer_receivable',
            sourceRecordId: (string) $receivable->id,
            actor: $actor,
        );

        $receivable->allocated_minor = $newAllocated;
        $receivable->refreshStatus();
        $receivable->save();
    }

    /**
     * Cumulative revenue split (merchandise / tax / delivery) over the FULLY-and-
     * PARTIALLY fulfilled quantities, from the frozen order snapshots. Proportional
     * rounding is stable: a fully-fulfilled line returns its exact line total.
     *
     * @return array{0:int, 1:int, 2:int}
     */
    private function cumulativeRevenue(Order $order): array
    {
        $merch = 0;
        $tax = 0;

        /** @var OrderItem $item */
        foreach ($order->items as $item) {
            $qty = (float) $item->quantity;
            $done = (float) $item->fulfilled_qty;
            if ($qty <= 0 || $done <= 0) {
                continue;
            }

            $ratio = min(1.0, $done / $qty);
            $merch += (int) round((int) $item->line_total_minor * $ratio);
            $tax += (int) round((int) $item->tax_alloc_minor * $ratio);
        }

        // §25 / §04 — delivery revenue is earned when the whole order ships.
        $complete = $order->items->isNotEmpty() && $order->items->every(
            fn (OrderItem $i): bool => (float) $i->fulfilled_qty >= (float) $i->quantity,
        );
        $delivery = $complete ? (int) $order->delivery_fee_minor : 0;

        return [$merch, $tax, $delivery];
    }

    private function lock(Order $order, string $currency): CustomerReceivable
    {
        /** @var CustomerReceivable $receivable */
        $receivable = CustomerReceivable::query()->firstOrNew(['order_id' => $order->id]);

        if (! $receivable->exists) {
            $receivable->fill([
                'order_number' => $order->order_number,
                'customer_id' => $order->user_id,
                'currency' => $currency,
                'version' => 1,
            ]);
            $receivable->save();
        }

        // Deterministic row lock so concurrent fulfilments / captures serialise (§34).
        return CustomerReceivable::query()->whereKey($receivable->id)->lockForUpdate()->firstOrFail();
    }
}
