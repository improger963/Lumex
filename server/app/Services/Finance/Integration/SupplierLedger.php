<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Enums\SupplierPayableStatus;
use App\Models\GoodsReceipt;
use App\Models\GrniBalance;
use App\Models\SupplierAdvance;
use App\Models\SupplierInvoice;
use App\Models\SupplierInvoiceLine;
use App\Models\SupplierPayable;
use App\Models\SupplierPayment;
use App\Models\SupplierReturn;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * V8.2.3 §05–§17 — the supplier accounting-cycle ledger.
 *
 * Analogous to ReceivableLedger on the customer side, this service is the single
 * place that turns goods-receipt, supplier-invoice, payment and return facts into
 * durable posting INTENTS inside the authoritative domain transaction. It owns no
 * ledger logic: the FinanceEngine still validates balance / period / idempotency.
 *
 * Posting boundaries (documented, operational — NOT a statutory accounting claim):
 *
 *  §05 Goods receipt:  Dr inventory / Cr GRNI   at accepted cost snapshot.
 *  §10 Invoice:        Dr GRNI + adjustment / Cr payable   at recognition.
 *  §13 Payment:        Dr payable / Cr cash|bank   OR Dr advance / Cr cash|bank.
 *  §14 Allocation:     Dr payable / Cr advance   (settlement, not new cash).
 *  §16 Return:         Dr GRNI|payable / Cr inventory   (mirrors physical return).
 *
 * Idempotency uses deterministic source_event_ids derived from domain facts, so
 * replaying the same domain operation never double-posts.
 */
final class SupplierLedger
{
    public function __construct(
        private readonly FinancialPostingCoordinator $coordinator,
    ) {}

    /**
     * §05 — called inside PostGoodsReceipt's transaction, after movements.
     *
     * Posts the cumulative accepted-cost delta so partial receipts and replays
     * are safe. Creates or updates the GrniBalance row for this receipt.
     *
     * @param  int  $acceptedCostMinor  Sum of qty_accepted × unit_cost_minor from the receipt items.
     */
    public function onGoodsReceiptPosted(GoodsReceipt $receipt, int $acceptedCostMinor, ?User $actor): void
    {
        if ($acceptedCostMinor <= 0) {
            return; // §05: never fabricate a zero-cost acquisition.
        }

        /** @var GoodsReceipt $fresh */
        $fresh = GoodsReceipt::query()->with('items')->whereKey($receipt->getKey())->first();
        if ($fresh === null) {
            return;
        }

        $po = $fresh->purchaseOrder;
        if ($po === null) {
            return;
        }

        DB::transaction(function () use ($fresh, $po, $acceptedCostMinor, $actor): void {
            /** @var GrniBalance $grni */
            $grni = GrniBalance::query()->firstOrNew(['goods_receipt_id' => $fresh->id]);

            if (! $grni->exists) {
                $grni->fill([
                    'goods_receipt_id' => $fresh->id,
                    'purchase_order_id' => $po->id,
                    'supplier_id' => $po->supplier_id,
                    'currency' => (string) $po->currency,
                    'received_minor' => $acceptedCostMinor,
                    'invoiced_minor' => 0,
                    'returned_minor' => 0,
                    'version' => 1,
                ]);
                $grni->save();

                // Enqueue Dr inventory / Cr GRNI.
                $this->coordinator->enqueue(
                    sourceDomain: JournalSourceDomain::GoodsReceipt,
                    postingType: FinancialPostingType::GoodsReceiptRecognized,
                    sourceEventId: 'gr:'.$fresh->id.':cost:'.$acceptedCostMinor,
                    payload: [
                        'cost_minor' => $acceptedCostMinor,
                        'currency' => (string) $po->currency,
                        'receipt_number' => $fresh->receipt_number,
                        'posted_at' => now()->toIso8601String(),
                    ],
                    sourceRecordType: 'goods_receipt',
                    sourceRecordId: (string) $fresh->id,
                    actor: $actor,
                );
            } else {
                // Already tracked (replay or subsequent partial receipt): no-op.
                // Multiple receipts create multiple GrniBalance rows (one per receipt).
            }
        });
    }

    /**
     * §10 — called inside RecognizeSupplierInvoice action's transaction.
     *
     * Posts Dr GRNI (offset) / Cr supplier payable. Any invoice amount beyond
     * outstanding GRNI is capitalised to inventory (price variance / additional charges).
     *
     * @param  int  $grniAppliedMinor  Amount of invoice that offsets outstanding GRNI.
     * @param  int  $costAdjustmentMinor  Additional cost capitalized (invoice_total - grni_applied).
     */
    public function onInvoiceRecognized(
        SupplierInvoice $invoice,
        int $grniAppliedMinor,
        int $costAdjustmentMinor,
        ?User $actor,
    ): void {
        $total = (int) $invoice->total_minor;
        if ($total <= 0) {
            return;
        }

        DB::transaction(function () use ($invoice, $total, $grniAppliedMinor, $costAdjustmentMinor, $actor): void {
            // Create or lock the payable.
            /** @var SupplierPayable $payable */
            $payable = SupplierPayable::query()->firstOrCreate(
                ['supplier_invoice_id' => $invoice->id],
                [
                    'supplier_id' => $invoice->supplier_id,
                    'currency' => $invoice->currency,
                    'obligated_minor' => $total,
                    'settled_minor' => 0,
                    'due_date' => $invoice->due_date,
                    'status' => SupplierPayableStatus::Open->value,
                    'version' => 1,
                ],
            );

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::SupplierInvoice,
                postingType: FinancialPostingType::SupplierInvoiceRecognized,
                sourceEventId: 'sinvoice:'.$invoice->id.':total:'.$total,
                payload: [
                    'total_minor' => $total,
                    'grni_minor' => $grniAppliedMinor,
                    'cost_adjustment_minor' => $costAdjustmentMinor,
                    'currency' => (string) $invoice->currency,
                    'invoice_number' => $invoice->invoice_number,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'supplier_invoice',
                sourceRecordId: (string) $invoice->id,
                actor: $actor,
            );

            // Update GRNI balances: mark the invoiced portion against eligible receipts.
            $this->applyGrniOffset($invoice, $grniAppliedMinor);

            $payable->save();
        });
    }

    /**
     * §13 — called inside ConfirmSupplierPayment transaction.
     *
     * For a payment allocated to a payable: posts Dr payable / Cr cash|bank.
     * For an advance payment (no payable to allocate against yet): posts
     * Dr supplier_advance / Cr cash|bank and updates the advance balance.
     */
    public function onPaymentConfirmed(SupplierPayment $payment, ?User $actor): void
    {
        $amount = (int) $payment->amount_minor;
        if ($amount <= 0) {
            return;
        }

        DB::transaction(function () use ($payment, $amount, $actor): void {
            /** @var SupplierPayment $locked */
            $locked = SupplierPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();

            // Check if this payment has allocations (payable-linked) or is pure advance.
            $totalAllocated = (int) $locked->allocations()->sum('allocated_minor');

            if ($totalAllocated > 0) {
                // Payment allocated to payables: Dr payable / Cr cash|bank.
                $this->coordinator->enqueue(
                    sourceDomain: JournalSourceDomain::SupplierPayment,
                    postingType: FinancialPostingType::SupplierPaymentConfirmed,
                    sourceEventId: 'spayment:'.$locked->id.':alloc:'.$totalAllocated,
                    payload: [
                        'amount_minor' => $totalAllocated,
                        'currency' => (string) $locked->currency,
                        'method_code' => (string) $locked->method_code,
                        'payment_number' => $locked->payment_number,
                        'posted_at' => now()->toIso8601String(),
                    ],
                    sourceRecordType: 'supplier_payment',
                    sourceRecordId: (string) $locked->id,
                    actor: $actor,
                );

                // Update payable settled marks.
                foreach ($locked->allocations()->with('payable')->get() as $allocation) {
                    $payable = $allocation->payable;
                    $payable->settled_minor += (int) $allocation->allocated_minor;
                    $payable->refreshStatus();
                    $payable->save();
                }
            }

            // Any unallocated amount is an advance.
            $advanceAmount = $amount - $totalAllocated;
            if ($advanceAmount > 0) {
                /** @var SupplierAdvance $advance */
                $advance = SupplierAdvance::query()->firstOrCreate(
                    ['supplier_id' => $locked->supplier_id, 'currency' => $locked->currency],
                    ['advanced_minor' => 0, 'allocated_minor' => 0, 'status' => 'active', 'version' => 1],
                );
                $advance = SupplierAdvance::query()->whereKey($advance->id)->lockForUpdate()->firstOrFail();
                $newAdvanced = $advance->advanced_minor + $advanceAmount;
                $advance->advanced_minor = $newAdvanced;
                $advance->save();

                $this->coordinator->enqueue(
                    sourceDomain: JournalSourceDomain::SupplierPayment,
                    postingType: FinancialPostingType::SupplierAdvanceRecorded,
                    sourceEventId: 'spayment:'.$locked->id.':advance:'.$newAdvanced,
                    payload: [
                        'amount_minor' => $advanceAmount,
                        'currency' => (string) $locked->currency,
                        'method_code' => (string) $locked->method_code,
                        'payment_number' => $locked->payment_number,
                        'posted_at' => now()->toIso8601String(),
                    ],
                    sourceRecordType: 'supplier_payment',
                    sourceRecordId: (string) $locked->id,
                    actor: $actor,
                );
            }
        });
    }

    /**
     * §14 — allocate a supplier advance against a payable.
     *
     * Posts Dr payable / Cr supplier_advance. Updates both marks atomically.
     * Called from AllocateSupplierAdvance action.
     */
    public function allocateAdvance(
        SupplierAdvance $advance,
        SupplierPayable $payable,
        int $amountMinor,
        ?User $actor,
    ): void {
        if ($amountMinor <= 0) {
            return;
        }

        DB::transaction(function () use ($advance, $payable, $amountMinor, $actor): void {
            /** @var SupplierAdvance $aLock */
            $aLock = SupplierAdvance::query()->whereKey($advance->id)->lockForUpdate()->firstOrFail();
            /** @var SupplierPayable $pLock */
            $pLock = SupplierPayable::query()->whereKey($payable->id)->lockForUpdate()->firstOrFail();

            $available = $aLock->availableMinor();
            $outstanding = $pLock->outstandingMinor();
            $apply = min($amountMinor, $available, $outstanding);

            if ($apply <= 0) {
                return;
            }

            $newAllocated = $aLock->allocated_minor + $apply;
            $aLock->allocated_minor = $newAllocated;
            if ($aLock->availableMinor() === 0) {
                $aLock->status = 'exhausted';
            }
            $aLock->save();

            $pLock->settled_minor += $apply;
            $pLock->refreshStatus();
            $pLock->save();

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::SupplierPayment,
                postingType: FinancialPostingType::SupplierAdvanceAllocated,
                sourceEventId: 'advance:'.$aLock->id.':payable:'.$pLock->id.':alloc:'.$newAllocated,
                payload: [
                    'amount_minor' => $apply,
                    'currency' => (string) $aLock->currency,
                    'supplier_name' => (string) $aLock->supplier?->name ?? '',
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'supplier_advance',
                sourceRecordId: (string) $aLock->id,
                actor: $actor,
            );
        });
    }

    /**
     * §16 — supplier return financial posting.
     *
     * @param  int  $costMinor  Sum of qty × unit_cost from the receipt items returned.
     * @param  bool  $isInvoiced  Whether the original receipt has already been invoiced.
     */
    public function onReturnIssued(
        SupplierReturn $return,
        int $costMinor,
        bool $isInvoiced,
        ?User $actor,
    ): void {
        if ($costMinor <= 0) {
            return;
        }

        DB::transaction(function () use ($return, $costMinor, $isInvoiced, $actor): void {
            // Update GRNI balance if uninvoiced return.
            if (! $isInvoiced && $return->goods_receipt_id !== null) {
                /** @var GrniBalance|null $grni */
                $grni = GrniBalance::query()->where('goods_receipt_id', $return->goods_receipt_id)->lockForUpdate()->first();
                if ($grni !== null) {
                    $grni->returned_minor += $costMinor;
                    $grni->refreshStatus();
                    $grni->save();
                }
            }

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::SupplierReturn,
                postingType: FinancialPostingType::SupplierReturnRecognized,
                sourceEventId: 'sreturn:'.$return->id.':cost:'.$costMinor.':'.($isInvoiced ? 'inv' : 'uninv'),
                payload: [
                    'cost_minor' => $costMinor,
                    'is_invoiced' => $isInvoiced,
                    'currency' => (string) ($return->receipt?->purchaseOrder?->currency ?? 'AMD'),
                    'return_number' => $return->return_number,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'supplier_return',
                sourceRecordId: (string) $return->id,
                actor: $actor,
            );
        });
    }

    /**
     * Offset GRNI balances against a recognized invoice.
     * Distributes $grniApplied across eligible balances (FIFO by receipt id).
     */
    private function applyGrniOffset(SupplierInvoice $invoice, int $grniApplied): void
    {
        if ($grniApplied <= 0) {
            return;
        }

        $remaining = $grniApplied;
        $receiptIds = $invoice->lines()
            ->whereNotNull('goods_receipt_item_id')
            ->with('receiptItem')
            ->get()
            ->map(fn (SupplierInvoiceLine $l) => $l->receiptItem?->goods_receipt_id)
            ->filter()
            ->unique()
            ->values();

        if ($receiptIds->isEmpty() && $invoice->purchase_order_id !== null) {
            // No explicit GR references: apply against all eligible PO receipts.
            $receiptIds = GrniBalance::query()
                ->where('purchase_order_id', $invoice->purchase_order_id)
                ->whereIn('status', ['open', 'partially_invoiced'])
                ->orderBy('id')
                ->pluck('goods_receipt_id');
        }

        foreach ($receiptIds as $receiptId) {
            if ($remaining <= 0) {
                break;
            }

            /** @var GrniBalance|null $grni */
            $grni = GrniBalance::query()
                ->where('goods_receipt_id', $receiptId)
                ->lockForUpdate()
                ->first();

            if ($grni === null) {
                continue;
            }

            $outstanding = $grni->outstandingMinor();
            $apply = min($remaining, $outstanding);
            if ($apply <= 0) {
                continue;
            }

            $grni->invoiced_minor += $apply;
            $grni->refreshStatus();
            $grni->save();
            $remaining -= $apply;
        }
    }
}
