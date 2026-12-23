<?php

namespace App\Listeners;

use App\Enums\TelegramEventType;
use App\Events\ChatEvent;
use App\Events\CommerceEvent;
use App\Events\OrderEvent;
use App\Models\Order;
use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Services\Communication\TemplateRenderer;
use App\Services\Telegram\Notifier;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Staff Telegram alerts from the existing domain events (Telegram Business
 * Notification Center §2).
 *
 * Hooked to OrderEvent / CommerceEvent / ChatEvent rather than to the write
 * Actions, so an alert follows the same authoritative dispatch that already
 * produced the audit row and the realtime envelope — the listener reads the
 * committed business records for every figure it sends and never invents one.
 *
 * The mapping is deliberately narrow:
 *  - `order.placed` / `order.cancelled` → the two order alerts;
 *  - `payment.reconciled`, `payment.cash.confirmed`, `payment.bank.confirmed`
 *    → payment confirmed (the captures this install actually emits);
 *    `payment.failed` → payment failed;
 *  - `return.requested` → new return request; `refund.executed` → refund completed;
 *  - a visitor chat message (the audit-bearing ChatEvent envelope whose
 *    `auditMeta.senderRole` is `visitor`) → new customer chat message. The
 *    duplicate admin-inbox envelope carries no audit and is ignored, so one
 *    inbound message alerts once.
 *
 * Wholesale applications are NOT mapped: this platform has no wholesale
 * application workflow (only wholesale pricing), and §2 forbids fabricating
 * events for unsupported workflows.
 *
 * A failure here must never roll back or fail the mutation that already
 * committed — the order/payment exists; the log line is the loud part, exactly
 * as {@see NotifyCustomerOnOrderChange} behaves (§6).
 */
final class NotifyStaffOnTelegram
{
    public function __construct(
        private readonly Notifier $notifier,
        private readonly TemplateRenderer $renderer,
    ) {}

    public function handleOrder(OrderEvent $event): void
    {
        $type = match ($event->broadcastType) {
            'order.placed' => TelegramEventType::OrderNew,
            'order.cancelled' => TelegramEventType::OrderCancelled,
            default => null,
        };

        if ($type === null || $event->targetId === null) {
            return;
        }

        try {
            $order = Order::query()
                ->with(['addresses', 'user:id,name'])
                ->find($event->targetId);

            if ($order === null) {
                return;
            }

            $vars = $type === TelegramEventType::OrderNew
                ? $this->orderNewVars($order)
                : $this->orderCancelledVars($order, $event);

            $this->notifier->notify($type, $vars, [
                'entityType' => 'order',
                'entityId' => (string) $order->id,
            ]);
        } catch (Throwable $e) {
            report($e);
        }
    }

    public function handleCommerce(CommerceEvent $event): void
    {
        $type = match ($event->broadcastType) {
            'payment.reconciled', 'payment.cash.confirmed', 'payment.bank.confirmed' => TelegramEventType::PaymentConfirmed,
            'payment.failed' => TelegramEventType::PaymentFailed,
            'return.requested' => TelegramEventType::ReturnRequested,
            'refund.executed' => TelegramEventType::RefundCompleted,
            default => null,
        };

        if ($type === null || $event->targetId === null) {
            return;
        }

        try {
            $vars = match ($type) {
                TelegramEventType::PaymentConfirmed => $this->paymentVars($event, false),
                TelegramEventType::PaymentFailed => $this->paymentVars($event, true),
                TelegramEventType::ReturnRequested => $this->returnVars($event),
                TelegramEventType::RefundCompleted => $this->refundVars($event),
            };

            if ($vars === null) {
                return;
            }

            $this->notifier->notify($type, $vars, [
                'entityType' => $event->targetType,
                'entityId' => (string) $event->targetId,
            ]);
        } catch (Throwable $e) {
            report($e);
        }
    }

    public function handleChat(ChatEvent $event): void
    {
        // One inbound visitor message alerts once: the audit-bearing envelope
        // carries the sender role, the duplicate admin-inbox envelope (audit
        // null) is ignored, and staff replies are not news for staff.
        if ($event->audit === null
            || $event->broadcastType !== 'chat.message'
            || ($event->auditMeta['senderRole'] ?? null) !== 'visitor') {
            return;
        }

        try {
            $message = (array) ($event->payload['message'] ?? []);
            $text = trim((string) ($message['text'] ?? ''));

            if ($text === '') {
                return;
            }

            $this->notifier->notify(TelegramEventType::ChatMessage, [
                'customerName' => (string) ($event->auditMeta['visitorName'] ?? $message['senderName'] ?? ''),
                'messagePreview' => mb_substr($text, 0, 200),
                'createdAt' => self::businessNow(),
            ], [
                'entityType' => 'chat_conversation',
                'entityId' => $event->conversationUuid,
            ]);
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function orderNewVars(Order $order): array
    {
        return [
            'orderNumber' => (string) $order->order_number,
            'orderId' => (string) $order->id,
            'customerName' => $this->customerName($order),
            'itemsCount' => (string) $order->items()->count(),
            'total' => $this->renderer->formatAmd((int) $order->total_minor),
            'currency' => (string) ($order->currency ?: config('lumex.currency', 'AMD')),
            'paymentMethod' => (string) ($order->payment_method ?? ''),
            'paymentStatus' => (string) ($order->payment_status?->value ?? ''),
            'deliveryMethod' => (string) ($order->delivery_method ?? ''),
            'orderStatus' => (string) $order->status->value,
            'createdAt' => self::businessStamp($order->placed_at ?? $order->created_at),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function orderCancelledVars(Order $order, OrderEvent $event): array
    {
        return [
            'orderNumber' => (string) $order->order_number,
            'orderId' => (string) $order->id,
            'customerName' => $this->customerName($order),
            'total' => $this->renderer->formatAmd((int) $order->total_minor),
            'currency' => (string) ($order->currency ?: config('lumex.currency', 'AMD')),
            'reason' => (string) ($event->hint['reason'] ?? $event->auditMeta['reason_code'] ?? ''),
            'createdAt' => self::businessStamp($order->cancelled_at ?? $order->created_at),
        ];
    }

    /**
     * Payment figures come from the authoritative record the event named: an
     * attempt for cash/bank confirmations and failures, the intent itself for
     * a reconciliation. Nothing is derived from the hint's copy of them.
     *
     * @return array<string, mixed>|null
     */
    private function paymentVars(CommerceEvent $event, bool $failed): ?array
    {
        if ($event->targetType === 'payment_attempt') {
            $attempt = PaymentAttempt::query()->with('intent.order:id,order_number,currency')->find($event->targetId);
            $intent = $attempt?->intent;

            if ($attempt === null || $intent === null) {
                return null;
            }

            return [
                'orderNumber' => (string) ($intent->order?->order_number ?? ''),
                'orderId' => (string) ($intent->order?->id ?? ''),
                'amount' => $this->renderer->formatAmd((int) $attempt->amount_minor),
                'currency' => (string) ($intent->currency ?: config('lumex.currency', 'AMD')),
                'method' => (string) ($attempt->provider_code ?: $intent->method_code),
                'reason' => $failed ? (string) ($attempt->failure_reason_code ?: ($event->hint['reasonCode'] ?? '')) : '',
                'createdAt' => self::businessStamp($failed ? ($attempt->failed_at ?? $attempt->updated_at) : ($attempt->captured_at ?? $attempt->authorized_at ?? $attempt->updated_at)),
            ];
        }

        if ($event->targetType === 'payment_intent') {
            $intent = PaymentIntent::query()->with('order:id,order_number,currency')->find($event->targetId);

            if ($intent === null) {
                return null;
            }

            // A reconciliation confirms what was actually collected — the
            // intent's own collected total, never a guessed figure.
            return [
                'orderNumber' => (string) ($intent->order?->order_number ?? ''),
                'orderId' => (string) ($intent->order?->id ?? ''),
                'amount' => $this->renderer->formatAmd((int) $intent->collected_minor),
                'currency' => (string) ($intent->currency ?: config('lumex.currency', 'AMD')),
                'method' => (string) $intent->method_code,
                'reason' => '',
                'createdAt' => self::businessStamp($intent->updated_at),
            ];
        }

        return null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function returnVars(CommerceEvent $event): ?array
    {
        $return = ReturnRequest::query()->with('order:id,order_number')->find($event->targetId);

        if ($return === null) {
            return null;
        }

        return [
            'rmaNumber' => (string) $return->rma_number,
            'orderNumber' => (string) ($return->order?->order_number ?? ''),
            'orderId' => (string) ($return->order?->id ?? ''),
            'customerName' => (string) ($return->contact_name ?? ''),
            'reasonCode' => (string) ($return->reason_code ?? ''),
            'createdAt' => self::businessStamp($return->created_at),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function refundVars(CommerceEvent $event): ?array
    {
        $refund = Refund::query()->with('order:id,order_number,currency')->find($event->targetId);

        if ($refund === null) {
            return null;
        }

        return [
            'orderNumber' => (string) ($refund->order?->order_number ?? ''),
            'orderId' => (string) ($refund->order?->id ?? ''),
            'amount' => $this->renderer->formatAmd((int) $refund->amount_minor),
            'currency' => (string) ($refund->currency ?: $refund->order?->currency ?: config('lumex.currency', 'AMD')),
            'method' => (string) ($refund->execution_method ?? ''),
            'createdAt' => self::businessStamp($refund->executed_at ?? $refund->updated_at),
        ];
    }

    /**
     * Minimal customer identification: the frozen shipping recipient (what the
     * customer typed for this order), degrading to the account name. No email,
     * phone or address — §3 allows a minimal identifier only.
     */
    private function customerName(Order $order): string
    {
        $shipping = $order->addresses->first(fn ($address): bool => ($address->kind ?? null) === 'shipping')
            ?? $order->addresses->first();

        $name = trim((string) ($shipping?->recipient_name ?? ''));

        return $name !== '' ? $name : trim((string) ($order->user?->name ?? ''));
    }

    private static function businessStamp(mixed $value): string
    {
        if ($value === null) {
            return '';
        }

        return Carbon::parse($value)
            ->timezone((string) config('lumex.business_timezone', 'Asia/Yerevan'))
            ->format('Y-m-d H:i');
    }

    private static function businessNow(): string
    {
        return Carbon::now((string) config('lumex.business_timezone', 'Asia/Yerevan'))
            ->format('Y-m-d H:i');
    }
}
