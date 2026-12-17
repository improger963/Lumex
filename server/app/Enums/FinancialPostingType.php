<?php

namespace App\Enums;

use App\Services\Finance\Integration\PostingRules;
use App\Services\Finance\JournalPosting;

/**
 * Authoritative domain-originated posting rules (Backend V8.2 §02 / §35).
 *
 * Each case names a concrete financial consequence the integration layer knows
 * how to translate into a balanced {@see JournalPosting}.
 * A case is added ONLY when its posting rule is genuinely implemented in
 * {@see PostingRules} — the enum never lists a
 * planned-but-unbuilt flow, because an unimplemented type must fail closed rather
 * than post a fabricated entry. The set grows as V8.2 flows land (revenue
 * recognition, COGS, receivables/payables, supplier invoices, returns, refunds,
 * expenses, transfers, settlements, opening balances …).
 */
enum FinancialPostingType: string
{
    // §07 — confirmed customer money collection (cash / bank / provider).
    case PaymentReceived = 'payment_received';

    // §04 — merchandise/delivery/tax revenue recognised at the transfer-of-control
    // (fulfilment) boundary, against the customer receivable. Never at order
    // creation, never merely because money was received.
    case SaleRevenueRecognized = 'sale_revenue_recognized';

    // §08 — historical cost of the goods actually issued at the same boundary,
    // from original inventory-issue cost snapshots (never current supplier price,
    // never a zero substitute).
    case CostOfGoodsSoldRecognized = 'cost_of_goods_sold_recognized';

    // §06 / §07 — a previously-received customer advance applied against a
    // recognised receivable (Dr advance / Cr receivable); settlement, not new cash.
    case CustomerAdvanceAllocated = 'customer_advance_allocated';

    public function label(): string
    {
        $value = __('finance.posting_types.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
