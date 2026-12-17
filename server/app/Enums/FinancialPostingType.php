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

    // V8.2.3 §05 — accepted goods receipt: Dr inventory / Cr GRNI.
    // Posted inside the goods-receipt transaction at the authoritative cost snapshot.
    case GoodsReceiptRecognized = 'goods_receipt_recognized';

    // V8.2.3 §10 — recognized supplier invoice: Dr GRNI / Cr supplier payable.
    // Only posted when the invoice is approved AND passes matching.
    case SupplierInvoiceRecognized = 'supplier_invoice_recognized';

    // V8.2.3 §13 — confirmed supplier payment against a recognized payable:
    // Dr supplier payable / Cr cash|bank. Never posted before confirmation.
    case SupplierPaymentConfirmed = 'supplier_payment_confirmed';

    // V8.2.3 §13 — supplier payment made before a payable exists (advance):
    // Dr supplier advance / Cr cash|bank.
    case SupplierAdvanceRecorded = 'supplier_advance_recorded';

    // V8.2.3 §14 — advance allocated against a recognized payable:
    // Dr supplier payable / Cr supplier advance. Settlement, not new cash.
    case SupplierAdvanceAllocated = 'supplier_advance_allocated';

    // V8.2.3 §16 — goods physically returned to supplier (financial reversal):
    // If uninvoiced: Dr GRNI / Cr inventory.
    // If invoiced:    Dr supplier payable / Cr inventory.
    case SupplierReturnRecognized = 'supplier_return_recognized';

    // V8.3 §2 — income booked against a settlement account (cash|bank) and a
    // category-mapped revenue leaf: Dr cash|bank / Cr <category ledger>.
    case IncomeRecorded = 'income_recorded';

    // V8.3 §2 — expense booked against a settlement account (cash|bank) and a
    // category-mapped expense leaf: Dr <category ledger> / Cr cash|bank.
    case ExpenseRecorded = 'expense_recorded';

    // V8.3 §2 — money moved between two internal FinancialAccounts:
    // Dr destination / Cr source (both on the same or sibling settlement leaf).
    case InternalTransferExecuted = 'internal_transfer_executed';

    // V8.3.2 §2 — an EXECUTED customer refund reverses recognized revenue at the
    // immutable snapshot split: Dr sales/delivery revenue + Dr tax / Cr cash|bank.
    // Never posted for obligations that were only approved, never executed.
    case CustomerRefundIssued = 'customer_refund_issued';

    // V8.3.2 §2 — resellable returned goods restocked at their ORIGINAL issue
    // cost: Dr inventory / Cr COGS. Reverses exactly what fulfilment recognised.
    case CustomerReturnRestocked = 'customer_return_restocked';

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
