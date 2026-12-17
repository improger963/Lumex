<?php

namespace App\Enums;

/**
 * Supplier payment lifecycle (V8.2.3 §12 / §13).
 *
 * Only a confirmed payment creates a financial posting. Draft, pending and
 * rejected/cancelled produce no journal entry.
 */
enum SupplierPaymentStatus: string
{
    case Draft = 'draft';
    case Pending = 'pending';
    case Confirmed = 'confirmed';
    case Rejected = 'rejected';
    case Cancelled = 'cancelled';

    /** Only confirmed payments post to the journal. */
    public function isPostable(): bool
    {
        return $this === self::Confirmed;
    }

    public function label(): string
    {
        $value = __('finance.supplier_payment_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
