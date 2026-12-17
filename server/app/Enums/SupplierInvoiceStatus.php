<?php

namespace App\Enums;

/**
 * Lifecycle of an operational supplier invoice (V8.2.3 §07 / §09).
 *
 * Draft and submitted are operational states — no financial posting.
 * Approved means an authorised person has validated the 3-way match.
 * Recognized is the accounting moment: Dr GRNI / Cr supplier payable.
 * Rejected and cancelled never produce a posting.
 */
enum SupplierInvoiceStatus: string
{
    case Draft = 'draft';
    case Submitted = 'submitted';
    case UnderReview = 'under_review';
    case Approved = 'approved';
    case Recognized = 'recognized';
    case Rejected = 'rejected';
    case Cancelled = 'cancelled';

    /** Only approved invoices may be recognised. */
    public function isRecognizable(): bool
    {
        return $this === self::Approved;
    }

    /** A recognized invoice has a live payable obligation. */
    public function hasPayable(): bool
    {
        return $this === self::Recognized;
    }

    public function label(): string
    {
        $value = __('finance.supplier_invoice_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
