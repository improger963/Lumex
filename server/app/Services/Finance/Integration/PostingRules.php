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
