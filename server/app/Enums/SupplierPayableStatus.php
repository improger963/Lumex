<?php

namespace App\Enums;

/**
 * Supplier payable lifecycle (V8.2.3 §11).
 *
 * A payable is created when an invoice is recognised and settles through
 * payment allocations. Overdue is derived from due_date — it is NOT stored
 * as a separate permanent state.
 */
enum SupplierPayableStatus: string
{
    case Open = 'open';
    case PartiallySettled = 'partially_settled';
    case Settled = 'settled';
    case Cancelled = 'cancelled';

    public function isSettled(): bool
    {
        return $this === self::Settled;
    }

    public function label(): string
    {
        $value = __('finance.supplier_payable_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
