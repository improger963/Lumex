<?php

namespace App\Enums;

/**
 * Payment dimension (§21/§13) — kept strictly separate from order status.
 * V6 never processes real payments (§13): a method is chosen and recorded, but
 * `Paid` may only be set by an authorized, explicit reconciliation action — never
 * a fabricated success. Refund obligations belong to V7.
 */
enum OrderPaymentStatus: string
{
    case Unpaid = 'unpaid';
    case Paid = 'paid';
    case PartiallyRefunded = 'partially_refunded';
    case Refunded = 'refunded';

    public function isSettled(): bool
    {
        return $this === self::Paid;
    }

    public function label(): string
    {
        return __('orders.payment_statuses.'.$this->value);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
