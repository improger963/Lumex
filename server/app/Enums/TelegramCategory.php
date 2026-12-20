<?php

namespace App\Enums;

/**
 * Telegram notification categories (Telegram Business Notification Center).
 *
 * The unit an installation AND a staff binding can switch off. Finer than an
 * event type (one category covers several events, coarser than a template),
 * because that is the granularity the admin settings screen and the per-user
 * preference toggles are expressed in. Values are stable wire keys — they are
 * stored in the `categories` JSON columns and echoed by the admin API.
 */
enum TelegramCategory: string
{
    case Orders = 'orders';
    case Payments = 'payments';
    case Returns = 'returns';
    case Chat = 'chat';
    case Inventory = 'inventory';
    case Procurement = 'procurement';
    case Finance = 'finance';
    case Operations = 'operations';
    case Summary = 'summary';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }

    /**
     * Every category on — the default direction for an unconfigured preference.
     * A staff member who linked their account must still receive order alerts
     * they never saw a setting for; only an explicit off switches anything.
     *
     * @return array<string, bool>
     */
    public static function allEnabled(): array
    {
        $out = [];

        foreach (self::cases() as $case) {
            $out[$case->value] = true;
        }

        return $out;
    }
}
