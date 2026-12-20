<?php

namespace App\Enums;

use App\Services\Telegram\Notifier;

/**
 * The staff-facing Telegram event vocabulary (Telegram Business Notification Center).
 *
 * One case per real domain condition the platform can alert about. Every case
 * declares three things that must never drift, because they are what keeps the
 * integration inside the existing security model instead of beside it:
 *
 *  - `category()` — the switch an installation and a staff binding control.
 *  - `capability()` — the RBAC permission a recipient must hold to be selected
 *    AND to still hold when the delivery job re-checks before sending (§4:
 *    blocked or deactivated staff stop receiving protected notifications).
 *  - `adminRoute()` — the SPA deep link template embedded in the message. The
 *    link carries no token; opening it requires a normal authenticated,
 *    capability-checked admin session (§3).
 *
 * Event types are the template keys of the `telegram` outbox channel: the value
 * doubles as the row's `template_key` and as the `telegram_templates` key.
 */
enum TelegramEventType: string
{
    case OrderNew = 'order_new';
    case OrderCancelled = 'order_cancelled';
    case PaymentConfirmed = 'payment_confirmed';
    case PaymentFailed = 'payment_failed';
    case ReturnRequested = 'return_requested';
    case RefundCompleted = 'refund_completed';
    case ChatMessage = 'chat_message';
    case LowStock = 'low_stock';
    case OutOfStock = 'out_of_stock';
    case SupplierPaymentDue = 'supplier_payment_due';
    case FinancePostingFailed = 'finance_posting_failed';
    case AppFailure = 'app_failure';
    case BackupFailure = 'backup_failure';
    case DailySummary = 'daily_summary';

    public function category(): TelegramCategory
    {
        return match ($this) {
            self::OrderNew, self::OrderCancelled => TelegramCategory::Orders,
            self::PaymentConfirmed, self::PaymentFailed => TelegramCategory::Payments,
            self::ReturnRequested, self::RefundCompleted => TelegramCategory::Returns,
            self::ChatMessage => TelegramCategory::Chat,
            self::LowStock, self::OutOfStock => TelegramCategory::Inventory,
            self::SupplierPaymentDue => TelegramCategory::Procurement,
            self::FinancePostingFailed => TelegramCategory::Finance,
            self::AppFailure, self::BackupFailure => TelegramCategory::Operations,
            self::DailySummary => TelegramCategory::Summary,
        };
    }

    /**
     * The capability a recipient must hold. `null` means "any active staff
     * account with a live binding" — currently only the daily summary, whose
     * commercial figures are additionally gated per recipient by `financial()`.
     */
    public function capability(): ?string
    {
        return match ($this) {
            self::OrderNew, self::OrderCancelled => Permission::ORDERS,
            self::PaymentConfirmed, self::PaymentFailed, self::RefundCompleted => Permission::PAYMENTS,
            self::ReturnRequested => Permission::RETURNS,
            self::ChatMessage => Permission::CHATS,
            self::LowStock, self::OutOfStock => Permission::INVENTORY,
            self::SupplierPaymentDue => Permission::SUPPLIERS,
            self::FinancePostingFailed => Permission::FINANCE,
            self::AppFailure => Permission::SETTINGS,
            self::BackupFailure => Permission::BACKUP,
            self::DailySummary => Permission::DASHBOARD,
        };
    }

    /**
     * Whether this event's content carries money figures. Used two ways: the
     * daily summary omits finance-gated lines for recipients without the
     * `finance` capability, and the pre-delivery re-check treats a capability
     * loss on a financial event as a hard stop (the message is parked, not
     * sent to someone who no longer may see it).
     */
    public function financial(): bool
    {
        return in_array($this, [
            self::PaymentConfirmed, self::PaymentFailed, self::RefundCompleted,
            self::FinancePostingFailed, self::SupplierPaymentDue, self::DailySummary,
        ], true);
    }

    /**
     * Operational alerts are storm-prone by nature (a stock sweep, a retry loop,
     * a chat flurry), so they carry a throttle window keyed on event+entity in
     * {@see Notifier::notify()}. Customer-driven events
     * (orders, payments) deduplicate by idempotency key instead and are never
     * silently swallowed by a throttle.
     */
    public function throttled(): bool
    {
        return ! in_array($this, [
            self::OrderNew, self::OrderCancelled, self::PaymentConfirmed,
            self::PaymentFailed, self::ReturnRequested, self::RefundCompleted,
            self::DailySummary,
        ], true);
    }

    /**
     * SPA deep-link template. `{token}` placeholders are substituted from the
     * event's variables by the notifier; the result is appended to the frontend
     * origin as an admin link that requires a normal authenticated session.
     */
    public function adminRoute(): string
    {
        return match ($this) {
            self::OrderNew, self::OrderCancelled => '/admin/orders/{orderNumber}',
            self::PaymentConfirmed, self::PaymentFailed => '/admin/payments',
            self::ReturnRequested => '/admin/returns/{rmaNumber}',
            self::RefundCompleted => '/admin/refunds',
            self::ChatMessage => '/admin/chats',
            self::LowStock, self::OutOfStock => '/admin/inventory',
            self::SupplierPaymentDue => '/admin/suppliers',
            self::FinancePostingFailed => '/admin/finance',
            self::AppFailure => '/admin/audit',
            self::BackupFailure => '/admin/settings',
            self::DailySummary => '/admin/finance/reports',
        };
    }

    /**
     * The `{{tokens}}` a template of this type may substitute. Same contract as
     * NotificationTemplateKey::variables(): the renderer blanks anything not
     * listed, so an editor can validate copy instead of leaking a literal.
     *
     * @return list<string>
     */
    public function variables(): array
    {
        return match ($this) {
            self::OrderNew => [
                'orderNumber', 'customerName', 'itemsCount', 'total', 'currency',
                'paymentMethod', 'paymentStatus', 'deliveryMethod', 'orderStatus',
                'createdAt', 'adminUrl',
            ],
            self::OrderCancelled => [
                'orderNumber', 'customerName', 'total', 'currency', 'reason',
                'createdAt', 'adminUrl',
            ],
            self::PaymentConfirmed => ['orderNumber', 'amount', 'currency', 'method', 'createdAt', 'adminUrl'],
            self::PaymentFailed => ['orderNumber', 'amount', 'currency', 'method', 'reason', 'createdAt', 'adminUrl'],
            self::ReturnRequested => ['rmaNumber', 'orderNumber', 'customerName', 'reasonCode', 'createdAt', 'adminUrl'],
            self::RefundCompleted => ['orderNumber', 'amount', 'currency', 'method', 'createdAt', 'adminUrl'],
            self::ChatMessage => ['customerName', 'messagePreview', 'createdAt', 'adminUrl'],
            self::LowStock, self::OutOfStock => ['productName', 'sku', 'available', 'threshold', 'warehouse', 'adminUrl'],
            self::SupplierPaymentDue => [
                'supplierName', 'invoiceNumber', 'amount', 'currency', 'dueDate', 'daysUntilDue', 'adminUrl',
            ],
            self::FinancePostingFailed => ['postingType', 'sourceDomain', 'attempts', 'lastError', 'adminUrl'],
            self::AppFailure => ['exceptionClass', 'path', 'message', 'adminUrl'],
            self::BackupFailure => ['message', 'adminUrl'],
            self::DailySummary => [
                'date', 'newOrdersCount', 'newOrdersTotal', 'completedOrdersCount', 'cancelledOrdersCount',
                'confirmedPaymentsCount', 'confirmedPaymentsTotal', 'recognizedRevenue', 'refundsCount',
                'refundsTotal', 'pendingOrdersCount', 'lowStockCount', 'lowStockLines', 'financeLines',
                'adminUrl',
            ],
        };
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
