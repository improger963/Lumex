<?php

namespace App\Enums;

/**
 * Delivery dimension (§21/§12) — its own timeline, never conflated with the
 * commercial status or payment. V6 stops at the hand-off: `Scheduled`/`Dispatched`
 * are recorded from checkout selections and admin actions, but carrier tracking is
 * a Backend V7 integration (§12/§28). `Returned` reflects a completed return, which
 * itself belongs to the (future) returns workflow — V6 never fabricates it.
 */
enum OrderDeliveryStatus: string
{
    case None = 'none';               // not applicable / pickup
    case Scheduled = 'scheduled';
    case Dispatched = 'dispatched';
    case Delivered = 'delivered';
    case Returned = 'returned';

    public function label(): string
    {
        return __('orders.delivery_statuses.'.$this->value);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
