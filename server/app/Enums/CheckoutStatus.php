<?php

namespace App\Enums;

/** Checkout session lifecycle (§11/§14). */
enum CheckoutStatus: string
{
    case Open = 'open';
    case Quoted = 'quoted';
    case AwaitingConfirmation = 'awaiting_confirmation'; // terms changed → re-confirm (§14)
    case Placed = 'placed';
    case Expired = 'expired';
    case Abandoned = 'abandoned';

    public function isFinal(): bool
    {
        return in_array($this, [self::Placed, self::Expired, self::Abandoned], true);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
