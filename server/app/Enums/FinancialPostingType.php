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
