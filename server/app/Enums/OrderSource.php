<?php

namespace App\Enums;

/** Order origination channel — mirrors the frontend OrderSource vocabulary (§02). */
enum OrderSource: string
{
    case Website = 'website';
    case Telephone = 'telephone';
    case Whatsapp = 'whatsapp';
    case Viber = 'viber';
    case Telegram = 'telegram';
    case Instagram = 'instagram';
    case Facebook = 'facebook';
    case InStore = 'in_store';
    case Other = 'other';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
