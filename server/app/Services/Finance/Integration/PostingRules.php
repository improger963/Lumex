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
