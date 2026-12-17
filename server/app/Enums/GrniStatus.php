<?php

namespace App\Enums;

/**
 * GRNI balance lifecycle (V8.2.3 §06).
 *
 * Tracks how much of an accepted goods receipt has been covered by
 * recognized supplier invoices. Cancelled when the receipt is voided.
 */
enum GrniStatus: string
{
    case Open = 'open';
    case PartiallyInvoiced = 'partially_invoiced';
    case FullyInvoiced = 'fully_invoiced';
    case Cancelled = 'cancelled';

    public function isEligible(): bool
    {
        return $this === self::Open || $this === self::PartiallyInvoiced;
    }

    public function label(): string
    {
        $value = __('finance.grni_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
