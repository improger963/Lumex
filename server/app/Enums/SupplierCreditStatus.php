<?php

namespace App\Enums;

/**
 * Supplier credit lifecycle (V8.2.3 §17).
 *
 * Credits arise from supplier returns or price adjustments and represent
 * an amount the supplier owes back to LUMEX. They may be allocated against
 * future payables or refunded.
 */
enum SupplierCreditStatus: string
{
    case Issued = 'issued';
    case PartiallyApplied = 'partially_applied';
    case FullyApplied = 'fully_applied';
    case Refunded = 'refunded';
    case Cancelled = 'cancelled';

    /** A credit is available for allocation if not fully consumed. */
    public function isAvailable(): bool
    {
        return $this === self::Issued || $this === self::PartiallyApplied;
    }

    public function label(): string
    {
        $value = __('finance.supplier_credit_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
