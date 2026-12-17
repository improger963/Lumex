<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Exceptions\ApiException;
use App\Models\FinancialPostingJob;
use App\Services\Finance\JournalLineDraft;
use App\Services\Finance\JournalPosting;
use Illuminate\Support\Carbon;

/**
 * V8.2 Finance §02 — the ONE centralized translation layer between authoritative
 * domain facts and balanced double-entry postings.
 *
 * It is deliberately NOT another accounting engine: it owns no ledger logic. It
 * reads a posting intent's payload, resolves logical accounts through the fail-closed
 * {@see AccountResolver}, and returns a {@see JournalPosting} that the FinanceEngine
 * then validates and records. All invariants (balance, period, immutability,
 * idempotency) stay enforced centrally in FinanceEngine (§06).
 *
 * A posting type is supported here ONLY once its rule genuinely exists. An unknown
 * type throws — the integration never fabricates an entry for a flow it has not
 * been taught (§02 / §35).
 */
final class PostingRules
{
    public function __construct(private readonly AccountResolver $accounts) {}

    /**
     * Build the balanced posting a resolved intent describes.
     *
     * @throws ApiException 422 for an unsupported type or a malformed payload
     */
    public function build(FinancialPostingJob $job): JournalPosting
    {
        return match ($job->posting_type) {
            FinancialPostingType::PaymentReceived => $this->forPaymentReceived($job),
            FinancialPostingType::SaleRevenueRecognized => $this->forSaleRevenueRecognized($job),
            FinancialPostingType::CostOfGoodsSoldRecognized => $this->forCostOfGoodsSold($job),
            FinancialPostingType::CustomerAdvanceAllocated => $this->forCustomerAdvanceAllocated($job),
            // V8.2.3 — supplier / procurement cycle
            FinancialPostingType::GoodsReceiptRecognized => $this->forGoodsReceiptRecognized($job),
            FinancialPostingType::SupplierInvoiceRecognized => $this->forSupplierInvoiceRecognized($job),
            FinancialPostingType::SupplierPaymentConfirmed => $this->forSupplierPaymentConfirmed($job),
            FinancialPostingType::SupplierAdvanceRecorded => $this->forSupplierAdvanceRecorded($job),
            FinancialPostingType::SupplierAdvanceAllocated => $this->forSupplierAdvanceAllocated($job),
            FinancialPostingType::SupplierReturnRecognized => $this->forSupplierReturnRecognized($job),
        };
    }

    /**
     * §07 — confirmed customer money collection. Distinguish receipt from revenue:
     * collected cash/bank is recorded against the customer ADVANCE (unearned)
     * liability until the revenue-recognition boundary posts it to revenue. This is
     * why confirming a payment never recognises revenue on its own (§05 / §07).
     *
     *   Dr cash | bank | (provider settlement)   amount
     *       Cr customer advance                  amount
     *
     * Amounts are exact integer minor units from the immutable payment transaction.
     */
    private function forPaymentReceived(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $amount = (int) ($payload['amount_minor'] ?? 0);

        if ($amount <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'A payment-received posting needs a positive amount.', [
                'job_id' => $job->id,
            ]);
        }

        $currency = (string) ($payload['currency'] ?? 'AMD');
        $settlementKey = $this->settlementAccountKey((string) ($payload['payment_method'] ?? ''));

        $debit = JournalLineDraft::debit(
            $this->accounts->resolve($settlementKey),
            $amount,
            null,
            isset($payload['order_number']) ? 'Order '.$payload['order_number'] : null,
        );
        $credit = JournalLineDraft::credit(
            $this->accounts->resolve('customer_advance'),
            $amount,
            null,
            'Customer receipt (unrecognized until revenue boundary)',
        );

        $posting = new JournalPosting(
            sourceDomain: $job->source_domain,
            sourceEventId: $job->source_event_id,
            currency: $currency,
            postedAt: isset($payload['posted_at']) ? Carbon::parse($payload['posted_at']) : Carbon::now(),
            sourceRecordType: $job->source_record_type,
            sourceRecordId: $job->source_record_id,
            description: 'Payment received'.(isset($payload['order_number']) ? ' — order '.$payload['order_number'] : ''),
        );

        return $posting->lines([$debit, $credit]);
    }

    /**
     * §04 — revenue recognition at the transfer-of-control (fulfilment) boundary.
     *
     * The domain has already computed the EXACT incremental merchandise / delivery /
     * tax minor units from the immutable order commercial snapshots; this rule only
     * translates them into a balanced posting against the customer receivable:
     *
     *   Dr customer receivable            recognised_total
     *       Cr sales revenue              merchandise
     *       Cr delivery revenue           delivery   (only when a fee was earned)
     *       Cr sales tax payable          tax        (only the configured liability)
     *
     * The three credit components MUST sum to the debit — an inconsistency is a
     * data error, so it fails closed rather than posting an unbalanced guess.
     */
    private function forSaleRevenueRecognized(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $merchandise = (int) ($payload['merchandise_minor'] ?? 0);
        $delivery = (int) ($payload['delivery_minor'] ?? 0);
        $tax = (int) ($payload['tax_minor'] ?? 0);
        $receivable = (int) ($payload['receivable_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($receivable <= 0 || $merchandise + $delivery + $tax !== $receivable) {
            throw new ApiException(422, 'FINANCE_UNBALANCED_FACTS', 'Revenue recognition components must be positive and sum to the receivable.', [
                'job_id' => $job->id,
                'merchandise' => $merchandise,
                'delivery' => $delivery,
                'tax' => $tax,
                'receivable' => $receivable,
            ]);
        }

        $memo = isset($payload['order_number']) ? 'Order '.$payload['order_number'] : null;
        $lines = [JournalLineDraft::debit($this->accounts->resolve('receivable'), $receivable, null, $memo)];
        if ($merchandise > 0) {
            $lines[] = JournalLineDraft::credit($this->accounts->resolve('sales_revenue'), $merchandise, null, 'Merchandise revenue');
        }
        if ($delivery > 0) {
            $lines[] = JournalLineDraft::credit($this->accounts->resolve('delivery_revenue'), $delivery, null, 'Delivery revenue');
        }
        if ($tax > 0) {
            $lines[] = JournalLineDraft::credit($this->accounts->resolve('tax_payable'), $tax, null, 'Sales tax payable');
        }

        return $this->posting($job, $currency, 'Sale revenue recognized'.(isset($payload['order_number']) ? ' — order '.$payload['order_number'] : ''))->lines($lines);
    }

    /**
     * §08 — historical COGS at the same boundary, from original inventory-issue cost.
     *
     *   Dr cost of goods sold     cost
     *       Cr merchandise inventory   cost
     *
     * A zero or missing cost is NEVER substituted — the domain only enqueues this
     * intent when authoritative issue cost exists, so a non-positive amount here is
     * a hard error, not a silent zero posting.
     */
    private function forCostOfGoodsSold(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $cost = (int) ($payload['cost_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($cost <= 0) {
            throw new ApiException(422, 'FINANCE_COST_MISSING', 'COGS must be a positive historical amount; never substituted with zero.', [
                'job_id' => $job->id,
            ]);
        }

        $memo = isset($payload['order_number']) ? 'Order '.$payload['order_number'] : null;

        return $this->posting($job, $currency, 'Cost of goods sold'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('cogs'), $cost, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve('inventory'), $cost, null, $memo),
        ]);
    }

    /**
     * §06 / §07 — a previously-received customer advance applied against a recognised
     * receivable. This is settlement of the liability, not new cash and not revenue:
     *
     *   Dr customer advance       amount
     *       Cr customer receivable    amount
     */
    private function forCustomerAdvanceAllocated(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $amount = (int) ($payload['amount_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($amount <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'An advance allocation needs a positive amount.', [
                'job_id' => $job->id,
            ]);
        }

        $memo = isset($payload['order_number']) ? 'Order '.$payload['order_number'] : null;

        return $this->posting($job, $currency, 'Customer advance allocated'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('customer_advance'), $amount, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve('receivable'), $amount, null, $memo),
        ]);
    }

    /** Shared posting envelope so every rule stamps the same source lineage. */
    private function posting(FinancialPostingJob $job, string $currency, string $description): JournalPosting
    {
        $payload = (array) $job->payload;

        return new JournalPosting(
            sourceDomain: $job->source_domain,
            sourceEventId: $job->source_event_id,
            currency: $currency,
            postedAt: isset($payload['posted_at']) ? Carbon::parse($payload['posted_at']) : Carbon::now(),
            sourceRecordType: $job->source_record_type,
            sourceRecordId: $job->source_record_id,
            description: $description,
        );
    }

    // ── V8.2.3 Supplier / Procurement rules ─────────────────────────────────────

    /**
     * V8.2.3 §05 — accepted goods receipt: inventory acquired, GRNI liability created.
     *
     *   Dr merchandise inventory (1210)    cost
     *       Cr goods received not invoiced (2020)   cost
     *
     * Cost is the authoritative frozen PO unit_cost × qty_accepted sum, never
     * current supplier prices. Zero cost is rejected — the domain must not
     * enqueue this intent unless real cost data exists.
     */
    private function forGoodsReceiptRecognized(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $cost = (int) ($payload['cost_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($cost <= 0) {
            throw new ApiException(422, 'FINANCE_COST_MISSING', 'Goods receipt posting requires a positive acquisition cost.', [
                'job_id' => $job->id,
            ]);
        }

        $memo = isset($payload['receipt_number']) ? 'Receipt '.$payload['receipt_number'] : null;

        return $this->posting($job, $currency, 'Goods receipt recognized'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('inventory'), $cost, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve('grni'), $cost, null, $memo),
        ]);
    }

    /**
     * V8.2.3 §10 — supplier invoice recognized: GRNI liability converted to AP.
     *
     *   Dr goods received not invoiced (2020)    grni_applied
     *   Dr merchandise inventory (1210)          cost_adjustment   [if price variance or additional charges]
     *       Cr supplier payable (2010)                            total_minor
     *
     * Balance: grni_applied + cost_adjustment === total_minor.
     * Never posts the same liability twice; idempotency is at the coordinator level.
     */
    private function forSupplierInvoiceRecognized(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $total = (int) ($payload['total_minor'] ?? 0);
        $grni = (int) ($payload['grni_minor'] ?? 0);
        $adjustment = (int) ($payload['cost_adjustment_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($total <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'Supplier invoice recognition requires a positive total.', [
                'job_id' => $job->id,
            ]);
        }
        if ($grni + $adjustment !== $total) {
            throw new ApiException(422, 'FINANCE_UNBALANCED_FACTS', 'GRNI + cost_adjustment must equal invoice total.', [
                'job_id' => $job->id,
                'grni' => $grni,
                'cost_adjustment' => $adjustment,
                'total' => $total,
            ]);
        }

        $memo = isset($payload['invoice_number']) ? 'Invoice '.$payload['invoice_number'] : null;
        $lines = [JournalLineDraft::credit($this->accounts->resolve('payable'), $total, null, $memo)];
        if ($grni > 0) {
            $lines[] = JournalLineDraft::debit($this->accounts->resolve('grni'), $grni, null, $memo);
        }
        if ($adjustment > 0) {
            $lines[] = JournalLineDraft::debit($this->accounts->resolve('inventory'), $adjustment, null, $memo);
        }

        return $this->posting($job, $currency, 'Supplier invoice recognized'.($memo ? ' — '.$memo : ''))->lines($lines);
    }

    /**
     * V8.2.3 §13 — confirmed supplier payment against a recognized payable.
     *
     *   Dr supplier payable (2010)      amount
     *       Cr cash (1010) | bank (1020)     amount
     *
     * Only called for payments that are allocated to existing payables.
     * Advance payments (no payable yet) use supplier_advance_recorded.
     */
    private function forSupplierPaymentConfirmed(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $amount = (int) ($payload['amount_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($amount <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'Supplier payment posting requires a positive amount.', [
                'job_id' => $job->id,
            ]);
        }

        $settlementKey = $this->settlementAccountKey((string) ($payload['method_code'] ?? ''));
        $memo = isset($payload['payment_number']) ? 'Payment '.$payload['payment_number'] : null;

        return $this->posting($job, $currency, 'Supplier payment confirmed'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('payable'), $amount, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve($settlementKey), $amount, null, $memo),
        ]);
    }

    /**
     * V8.2.3 §13 — supplier payment made before a payable exists (advance).
     *
     *   Dr supplier advance (1120)   amount
     *       Cr cash (1010) | bank (1020)  amount
     */
    private function forSupplierAdvanceRecorded(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $amount = (int) ($payload['amount_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($amount <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'Supplier advance recording requires a positive amount.', [
                'job_id' => $job->id,
            ]);
        }

        $settlementKey = $this->settlementAccountKey((string) ($payload['method_code'] ?? ''));
        $memo = isset($payload['payment_number']) ? 'Payment '.$payload['payment_number'] : null;

        return $this->posting($job, $currency, 'Supplier advance recorded'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('supplier_advance'), $amount, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve($settlementKey), $amount, null, $memo),
        ]);
    }

    /**
     * V8.2.3 §14 — supplier advance allocated against a recognized payable.
     *
     *   Dr supplier payable (2010)    amount
     *       Cr supplier advance (1120)    amount
     *
     * Settlement, not new cash — the cash/bank entry was already made when the
     * advance was recorded. This posting reduces both the asset and the liability.
     */
    private function forSupplierAdvanceAllocated(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $amount = (int) ($payload['amount_minor'] ?? 0);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($amount <= 0) {
            throw new ApiException(422, 'FINANCE_PAYLOAD_INVALID', 'Supplier advance allocation requires a positive amount.', [
                'job_id' => $job->id,
            ]);
        }

        $memo = isset($payload['supplier_name']) ? 'Supplier '.$payload['supplier_name'] : null;

        return $this->posting($job, $currency, 'Supplier advance allocated'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve('payable'), $amount, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve('supplier_advance'), $amount, null, $memo),
        ]);
    }

    /**
     * V8.2.3 §16 — goods returned to supplier (financial side).
     *
     * When the goods have NOT yet been invoiced (is_invoiced = false):
     *   Dr goods received not invoiced (2020)   cost
     *       Cr merchandise inventory (1210)          cost
     *
     * When the goods HAVE been invoiced (is_invoiced = true):
     *   Dr supplier payable (2010)              cost
     *       Cr merchandise inventory (1210)          cost
     *
     * The inventory movement is already posted by the physical return; this posting
     * is only the accounting mirror. Never double-reverses inventory.
     */
    private function forSupplierReturnRecognized(FinancialPostingJob $job): JournalPosting
    {
        $payload = (array) $job->payload;
        $cost = (int) ($payload['cost_minor'] ?? 0);
        $isInvoiced = (bool) ($payload['is_invoiced'] ?? false);
        $currency = (string) ($payload['currency'] ?? 'AMD');

        if ($cost <= 0) {
            throw new ApiException(422, 'FINANCE_COST_MISSING', 'Supplier return posting requires a positive return cost.', [
                'job_id' => $job->id,
            ]);
        }

        $debitKey = $isInvoiced ? 'payable' : 'grni';
        $memo = isset($payload['return_number']) ? 'Return '.$payload['return_number'] : null;

        return $this->posting($job, $currency, 'Supplier return recognized'.($memo ? ' — '.$memo : ''))->lines([
            JournalLineDraft::debit($this->accounts->resolve($debitKey), $cost, null, $memo),
            JournalLineDraft::credit($this->accounts->resolve('inventory'), $cost, null, $memo),
        ]);
    }

    /**
     * Map a payment method code to the settlement-side logical account. Cash methods
     * land in the cash till; bank transfer and (provisionally) online providers land
     * in the bank account until a dedicated provider-clearing account is provisioned.
     */
    private function settlementAccountKey(string $methodCode): string
    {
        return match ($methodCode) {
            'cash_on_delivery', 'cash_at_pickup', 'cash' => 'cash',
            default => 'bank',
        };
    }
}
