<?php

namespace App\Enums;

/**
 * Customer-facing preference groups (V9 §3) — mirrors NotificationEventGroup.
 *
 * Values stay camelCase (`backInStock`) because that is the wire key of
 * NotificationPreferences and of the admin preference form; the DB column holds
 * the same object, so no translation layer is needed and none can drift.
 *
 * A template declares exactly one group, and a group is the unit a customer can
 * switch off — so preference resolution is always "which group does this
 * template belong to", never "which template did the customer opt out of".
 */
enum NotificationEventGroup: string
{
    case Orders = 'orders';
    case Payments = 'payments';
    case BackInStock = 'backInStock';
    case Callbacks = 'callbacks';
    case Security = 'security';

    /**
     * Both channels on: an unconfigured preference must not silence an order
     * confirmation, which is the safer default the client also uses.
     *
     * @return array<string, array{email: bool, sms: bool}>
     */
    public static function defaultChannels(): array
    {
        $one = ['email' => true, 'sms' => true];

        return [
            self::Orders->value => $one,
            self::Payments->value => $one,
            self::BackInStock->value => $one,
            self::Callbacks->value => $one,
            self::Security->value => $one,
        ];
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
