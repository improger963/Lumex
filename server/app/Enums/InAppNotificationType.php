<?php

namespace App\Enums;

/**
 * In-app notification kinds (V9 §3) — mirrors InAppNotificationType.
 *
 * The bell is deliberately narrower than the outbox: only events a customer can
 * act on inside the storefront appear here, and `type` is what the UI groups by
 * and what the unread counter counts.
 */
enum InAppNotificationType: string
{
    case BackInStock = 'back_in_stock';
    case OrderStatus = 'order_status';
    case PaymentStatus = 'payment_status';
    case ChatReply = 'chat_reply';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
