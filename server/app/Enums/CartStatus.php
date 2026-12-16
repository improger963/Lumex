<?php

namespace App\Enums;

/** Cart lifecycle (§05/§06). */
enum CartStatus: string
{
    case Active = 'active';
    case Converted = 'converted';   // became an order
    case Merged = 'merged';         // guest cart folded into a customer cart (§07)
    case Expired = 'expired';
    case Abandoned = 'abandoned';

    public function isLive(): bool
    {
        return $this === self::Active;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
