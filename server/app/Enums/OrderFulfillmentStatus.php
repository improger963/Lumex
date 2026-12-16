<?php

namespace App\Enums;

/**
 * Fulfillment dimension (§21/§28) — derived from reserved-vs-consumed lines,
 * never from the commercial status. Partial fulfillment is supported only where
 * the ordered/fulfilled quantity columns allow it; a line is never over-picked.
 */
enum OrderFulfillmentStatus: string
{
    case Unfulfilled = 'unfulfilled';
    case PartiallyFulfilled = 'partially_fulfilled';
    case Fulfilled = 'fulfilled';

    public function isComplete(): bool
    {
        return $this === self::Fulfilled;
    }

    public function label(): string
    {
        return __('orders.fulfillment_statuses.'.$this->value);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
