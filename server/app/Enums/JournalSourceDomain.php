<?php

namespace App\Enums;

/**
 * Authoritative source domains that may originate a financial posting
 * (Backend V8 §10).
 *
 * FinanceEngine CONSUMES these — it never re-implements the commerce logic
 * (§06). Each posting is stamped with its source domain plus an immutable
 * source-record reference and a source-event id used for idempotency (§10 / §60).
 * `manual`/`adjustment`/`opening` are the human-authorised paths (§32 / §35).
 */
enum JournalSourceDomain: string
{
    case Order = 'order';
    case Payment = 'payment';
    case Refund = 'refund';
    case Return = 'return';
    case Fulfillment = 'fulfillment';
    case GoodsReceipt = 'goods_receipt';
    case SupplierInvoice = 'supplier_invoice';
    case SupplierPayment = 'supplier_payment';
    case SupplierReturn = 'supplier_return';
    case Expense = 'expense';
    case Cash = 'cash';
    case Bank = 'bank';
    case Transfer = 'transfer';
    case Adjustment = 'adjustment';
    case Opening = 'opening';
    case Manual = 'manual';

    public function label(): string
    {
        return __('finance.source_domains.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
