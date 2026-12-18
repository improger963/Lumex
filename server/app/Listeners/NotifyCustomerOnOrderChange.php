<?php

namespace App\Listeners;

use App\Enums\NotificationTemplateKey;
use App\Events\OrderEvent;
use App\Models\Order;
use App\Services\Communication\OrderNotifications;
use Throwable;

/**
 * Tell the customer when their order actually moved (V9 §3).
 *
 * Hooked to OrderEvent rather than to the write Actions, so a notification follows the
 * same dispatch that already produced the audit row and the Reverb envelope: any path
 * that legitimately changes an order's status reaches the customer, and a path that
 * fakes one still has to emit the event to be believed.
 *
 * Two filters decide what counts as news:
 *  - `changedFields` must include `status`. Fulfilment progress
 *    (`order.fulfilled`) and address amendments are staff-side bookkeeping the customer
 *    did not ask about, and emailing them would train the customer to ignore the mail
 *    that matters.
 *  - the new status must map to a template. `pending`/`processing` have no customer-facing
 *    letter, so they pass silently instead of receiving a generic "something changed".
 *
 * A failure here must never roll back or fail the mutation that already committed — the
 * order exists and the customer's money is taken; the log line is the loud part.
 */
final class NotifyCustomerOnOrderChange
{
    public function __construct(
        private readonly OrderNotifications $notifications,
    ) {}

    public function handle(OrderEvent $event): void
    {
        if (! in_array('status', $event->changedFields, true)) {
            return;
        }

        $orderId = $event->targetId;

        if ($orderId === null) {
            return;
        }

        try {
            /** @var Order|null $order */
            $order = Order::query()->with(['addresses', 'user'])->find($orderId);

            if ($order === null) {
                return;
            }

            $key = $event->broadcastType === 'order.placed'
                ? NotificationTemplateKey::OrderNew
                : NotificationTemplateKey::forOrderStatus($order->status);

            if ($key === null) {
                return;
            }

            $this->notifications->forOrder($order, $key);
        } catch (Throwable $e) {
            report($e);
        }
    }
}
