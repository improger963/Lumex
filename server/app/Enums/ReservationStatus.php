<?php

namespace App\Enums;

/**
 * Reservation lifecycle (Backend V4 §10).
 *
 * active → released | consumed | expired, strictly terminal afterwards.
 * Expiration is scheduled, safe and idempotent — re-running it on an already
 * settled reservation changes nothing.
 */
enum ReservationStatus: string
{
    case Active = 'active';
    case Released = 'released';
    case Consumed = 'consumed';
    case Expired = 'expired';

    public function isTerminal(): bool
    {
        return $this !== self::Active;
    }

    public function label(): string
    {
        return __('inventory.reservation_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
