<?php

namespace App\Enums;

/**
 * Payment dimension (§21/§13) — kept strictly separate from order status.
 * V7 (§15) adds pending/authorized/partially_paid/expired as the payment engine
 * takes over: `Paid` is set only by an authoritative capture/collection, and refund
 * states are set only by RefundEngine settlement — never a fabricated success.
 */
enum OrderPaymentStatus: string
{
    case Unpaid = 'unpaid';
    case Pending = 'pending';
    case Authorized = 'authorized';
    case PartiallyPaid = 'partially_paid';
    case Paid = 'paid';
    case Expired = 'expired';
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
