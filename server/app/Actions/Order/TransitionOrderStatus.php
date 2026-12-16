<?php

namespace App\Actions\Order;

use App\Actions\Order\Concerns\OrderLifecycle;
use App\Actions\Order\Concerns\RecordsOrderMutation;
use App\Enums\AuditEvent;
use App\Enums\OrderStatus;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Explicit order status transition (Backend V6 §21/§22).
 *
 * Admin controllers expose ONE endpoint per intended move (confirm, prepare,
 * ready, ship, deliver, complete) and call this with the fixed target — there is
 * no generic "set status" mutation (§21/§32). The move is validated against the
 * enum's forward-only edge map, applied atomically with an optimistic-concurrency
 * bump, journaled append-only, and broadcast after commit. Payment, fulfillment
 * and delivery dimensions are NOT touched here (§21: they each own their timeline).
 */
final class TransitionOrderStatus
{
    use OrderLifecycle, RecordsOrderMutation;

    public function __construct(private readonly Request $request) {}

    /** @return array{order: Order, replayed: bool} */
    public function handle(Order $order, OrderStatus $to, ?User $actor = null, ?int $expectedVersion = null, ?string $reason = null): array
    {
        $from = $order->status;

        if ($from === $to) {
            return ['order' => $order, 'replayed' => true];
        }

        $this->guardVersion((int) $order->version, $expectedVersion);
        $this->assertTransition($order, $to);

        $order->status = $to;

        match ($to) {
            OrderStatus::Confirmed => $order->confirmed_at ??= now(),
            OrderStatus::Completed => $order->completed_at = now(),
            default => null,
        };

        $order->save();
        $this->bumpVersion($order);

        $this->recordHistory(
            $order,
            $this->request,
            'status',
            'status',
            $from->value,
            $to->value,
            $actor,
            reasonCode: $reason ?? 'transition',
        );

        $audit = $to === OrderStatus::Completed ? AuditEvent::OrderCompleted : ($to === OrderStatus::Confirmed ? AuditEvent::OrderConfirmed : AuditEvent::OrderStatusChanged);
        $broadcast = match ($to) {
            OrderStatus::Confirmed => 'order.confirmed',
            OrderStatus::Completed => 'order.completed',
            OrderStatus::ReadyForPickup => 'order.ready',
            OrderStatus::Shipped => 'order.dispatched',
            default => 'order.status.changed',
        };

        $this->emit(
            $this->request,
            $audit,
            $broadcast,
            ['order' => (string) $order->id, 'order_number' => $order->order_number],
            $actor,
            targetType: 'order',
            targetId: (string) $order->id,
            hint: ['from' => $from->value, 'to' => $to->value],
            changedFields: ['status'],
            version: $order->version,
            customerUserId: $order->user_id,
        );

        return ['order' => $order, 'replayed' => false];
    }
}
