<?php

namespace App\Enums;

/**
 * Order line ↔ inventory reservation lifecycle (§23/§24). The reservation itself
 * is owned by InventoryEngine's InventoryReservation; this row mirrors the order's
 * view of it so consumption/release can never be applied twice.
 */
enum OrderAllocationStatus: string
{
    case Reserved = 'reserved';
    case Consumed = 'consumed';   // physically issued at fulfillment
    case Released = 'released';   // cancelled/reallocated
    case Expired = 'expired';

    public function isOpen(): bool
    {
        return $this === self::Reserved;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
