<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Models\CustomerReceivable;
use App\Models\Order;
use App\Models\OrderItem;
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
