<?php

namespace App\Enums;

/**
 * The 13 notification templates the platform can send (V9 §3).
 *
 * Mirrors NotificationTemplateKey in client/src/services/types.ts, and owns the
 * two mappings the notification center needs and that must not drift:
 * template → preference group (who may opt out) and template → variables (what a
 * renderer may substitute). A template key is a closed set on purpose: an unknown
 * key is a programming error, not a row someone can invent from the admin UI.
 */
enum NotificationTemplateKey: string
{
    case OrderNew = 'order_new';
    case OrderConfirmed = 'order_confirmed';
    case OrderPacked = 'order_packed';
    case OrderShipped = 'order_shipped';
    case OrderDelivered = 'order_delivered';
    case OrderCancelled = 'order_cancelled';
    case OrderReturned = 'order_returned';
    case OrderDeliveryUpdated = 'order_delivery_updated';
    case PaymentReceived = 'payment_received';
    case PaymentRefunded = 'payment_refunded';
    case BackInStock = 'back_in_stock';
    case CallbackReceived = 'callback_received';
    case PasswordReset = 'password_reset';

    /** Which opt-in bucket governs this template (NotificationEventGroup). */
    public function eventGroup(): NotificationEventGroup
    {
        return match ($this) {
            self::PaymentReceived, self::PaymentRefunded => NotificationEventGroup::Payments,
            self::BackInStock => NotificationEventGroup::BackInStock,
            self::CallbackReceived => NotificationEventGroup::Callbacks,
            self::PasswordReset => NotificationEventGroup::Security,
            default => NotificationEventGroup::Orders,
        };
    }

    /**
     * The {{tokens}} this template may use. Ported verbatim from
     * TEMPLATE_VARIABLES_BY_KEY in client/src/lib/notifications.ts so an editor
     * validated in either layer produces the same warning.
     *
     * @return list<string>
     */
    public function variables(): array
    {
        return match ($this) {
            self::OrderDeliveryUpdated => [
                'customerName', 'orderId', 'total', 'status', 'trackingUrl', 'promisedRange', 'reason',
            ],
            self::BackInStock => ['customerName', 'productName', 'sku', 'productUrl'],
            self::CallbackReceived, self::PasswordReset => ['customerName'],
            default => ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
        };
    }

    /**
     * Customer-visible template for an order lifecycle state. `null` for states
     * that are internal bookkeeping (Pending, Processing): a customer is not
     * emailed because a clerk clicked something.
     */
    public static function forOrderStatus(OrderStatus $status): ?self
    {
        return match ($status) {
            OrderStatus::Confirmed => self::OrderConfirmed,
            OrderStatus::Preparing, OrderStatus::ReadyForPickup => self::OrderPacked,
            OrderStatus::Shipped => self::OrderShipped,
            OrderStatus::Delivered, OrderStatus::Completed => self::OrderDelivered,
            OrderStatus::Cancelled => self::OrderCancelled,
            default => null,
        };
    }

    /**
     * Template for a payment outcome. Only terminal, customer-visible money
     * states notify — an authorization hold is not something a shopper needs a
     * letter about (§3: notifications describe facts, not internal transitions).
     */
    public static function forPaymentStatus(OrderPaymentStatus $status): ?self
    {
        return match ($status) {
            OrderPaymentStatus::Paid, OrderPaymentStatus::PartiallyPaid => self::PaymentReceived,
            OrderPaymentStatus::Refunded, OrderPaymentStatus::PartiallyRefunded => self::PaymentRefunded,
            default => null,
        };
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
