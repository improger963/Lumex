<?php

namespace App\Enums;

/** Outbound transport (V9 §3) — mirrors NotificationChannel. */
enum NotificationChannel: string
{
    case Email = 'email';
    case Sms = 'sms';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
