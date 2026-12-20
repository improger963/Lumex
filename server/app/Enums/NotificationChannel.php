<?php

namespace App\Enums;

/** Outbound transport (V9 §3) — mirrors NotificationChannel. */
enum NotificationChannel: string
{
    case Email = 'email';
    case Sms = 'sms';

    /**
     * Staff-facing Telegram alerts (Telegram Business Notification Center). Same
     * durable ledger as email/SMS: a row is `sent` only because the Bot API
     * accepted it, and `telegram_templates` keys double as the template keys.
     */
    case Telegram = 'telegram';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
