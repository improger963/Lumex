<?php

namespace App\Enums;

/**
 * V7 Payment transaction ledger (§14) — append-only financial records.
 * Never silently modify historical transactions; correct through compensating transactions (§14).
 * Keep payment records separate from future general accounting journals (§14).
 */
enum PaymentTransactionType: string
{
    case Authorization = 'authorization';
    case Capture = 'capture';
    case CashCollection = 'cash_collection';
    case BankTransferConfirmation = 'bank_transfer_confirmation';
    case AuthorizationReversal = 'authorization_reversal';
    case Refund = 'refund';
    case Correction = 'correction';

    public function label(): string
    {
        return __('payments.transaction_types.'.$this->value);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
