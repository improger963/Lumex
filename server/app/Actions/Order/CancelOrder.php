<?php

namespace App\Actions\Order;

use App\Actions\Order\Concerns\OrderLifecycle;
use App\Actions\Order\Concerns\RecordsOrderMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\OrderAllocationStatus;
use App\Enums\OrderStatus;
use App\Enums\ReservationStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryReservation;
use App\Models\Order;
use App\Models\OrderCancellation;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use Illuminate\Http\Request;

/**
 * Authorized order cancellation (Backend V6 §26).
 *
 * Cancellation is a single atomic transaction that releases the order's still-open
 * inventory reservations through InventoryEngine (never a direct balance edit) and
 * records WHY, WHO and WHAT was restored. Two hard rules from the spec are honoured:
 *
 *   • No double stock restoration — only reservations still in `reserved` are
 *     released; a line already physically issued (consumed at fulfilment) is left
 *     alone and flagged `physical_already_issued` so the return workflow (V7), not
 *     this path, owns putting it back (§26).
 *   • No fabricated refunds — a refund obligation is recorded as data for V7 only
 *     when money was actually captured; V6 never processes a payment or refund.
 *
 * A consumed coupon is NOT silently made reusable (§25): restoring eligibility is a
 * business rule the V5 policy does not grant here, so `coupon_released` stays false.
 */
final class CancelOrder
{
    use OrderLifecycle, RecordsOrderMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $inventory,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{order: Order, replayed: bool, restocked: bool} */
    public function handle(
        Order $order,
        User|string|null $actor,
        string $reasonCode,
        ?string $note = null,
        ?int $expectedVersion = null,
    ): array {
        $actorUser = $actor instanceof User ? $actor : null;
        $byType = is_string($actor) ? $actor : ($actorUser === null ? 'system' : ($this->isStaff($actorUser) ? 'admin' : 'customer'));

        if ($order->status === OrderStatus::Cancelled) {
            // Already cancelled: idempotent replay, never a second release (§26).
            return ['order' => $order, 'replayed' => true, 'restocked' => (bool) $order->cancellation?->restocked];
        }

        if (! $order->status->isCancellable()) {
            throw new ApiException(422, 'CANNOT_CANCEL', __('orders.errors.CANNOT_CANCEL'), [
                'status' => $order->status->value,
            ]);
        }

        $this->guardVersion((int) $order->version, $expectedVersion);
        // Cancelled is a legal edge from every cancellable state (§21).
        if (! $order->status->canTransitionTo(OrderStatus::Cancelled)) {
            throw new ApiException(422, 'INVALID_TRANSITION', __('orders.errors.INVALID_TRANSITION'));
        }

        $out = $this->inventory->run(function () use ($order, $actorUser, $byType, $reasonCode, $note): array {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($order->getKey())->lockForUpdate()->firstOrFail();

            $released = 0;
            $alreadyIssued = false;

            foreach ($locked->allocations()->where('status', OrderAllocationStatus::Reserved->value)->get() as $allocation) {
                $warehouse = Warehouse::query()->findOrFail($allocation->warehouse_id);
                $sellable = $this->sellables->resolve((string) $allocation->sellable_type, (int) $allocation->sellable_id);

                $this->inventory->apply($sellable, $warehouse, MovementType::ReservationReleased, (string) $allocation->quantity, [
                    'reference_type' => 'order',
                    'reference_id' => (string) $locked->id,
                    'reference_number' => $locked->order_number,
                    'reason' => 'cancellation',
                    'actor' => $actorUser,
                    'idempotency_key' => 'cancel:'.$locked->id.':'.$allocation->id,
                ]);

                $allocation->forceFill([
                    'status' => OrderAllocationStatus::Released,
                    'released_at' => now(),
                    'release_reason' => $reasonCode,
                ])->save();

                if ($allocation->inventory_reservation_id !== null) {
                    InventoryReservation::query()
                        ->whereKey($allocation->inventory_reservation_id)
                        ->where('status', ReservationStatus::Active->value)
                        ->update(['status' => ReservationStatus::Released->value, 'released_at' => now()]);
                }

                $released++;
            }

            // Anything already consumed physically left the shelf — returns own it, not this (§26).
            $alreadyIssued = $locked->allocations()->where('status', OrderAllocationStatus::Consumed->value)->exists();

            $locked->forceFill(['status' => OrderStatus::Cancelled, 'cancelled_at' => now()])->save();
            $this->bumpVersion($locked);

            OrderCancellation::query()->create([
                'order_id' => $locked->id,
                'reason_code' => $reasonCode,
                'reason_note' => $note,
                'cancelled_by_type' => $byType,
                'cancelled_by_id' => $actorUser?->id,
                'restocked' => $released > 0,
                'physical_already_issued' => $alreadyIssued,
                'coupon_released' => false, // §25: consumed eligibility is not auto-restored
                'refund_obligation' => $locked->payment_status->isSettled()
                    ? ['amount_minor' => $locked->total_minor, 'currency' => $locked->currency, 'status' => 'pending_v7']
                    : null,
                'cancelled_at' => now(),
            ]);

            $this->recordHistory(
                $locked,
                $this->request,
                'status',
                'status',
                $order->status->value,
                OrderStatus::Cancelled->value,
                $actorUser,
                reasonCode: $reasonCode,
                note: $note,
                metadata: ['restocked_units_lines' => $released, 'physical_already_issued' => $alreadyIssued],
            );

            return ['released' => $released, 'already_issued' => $alreadyIssued, 'order' => $locked];
        });

        $this->emit(
            $this->request,
            AuditEvent::OrderCancelled,
            'order.cancelled',
            ['order' => (string) $order->id, 'order_number' => $order->order_number],
            $actorUser,
            targetType: 'order',
            targetId: (string) $order->id,
            hint: ['reason' => $reasonCode, 'restocked' => $out['released'] > 0],
            changedFields: ['status'],
            version: $out['order']->version,
            auditMeta: ['reason_code' => $reasonCode, 'cancelled_by' => $byType],
            customerUserId: $order->user_id,
        );

        return ['order' => $out['order'], 'replayed' => false, 'restocked' => $out['released'] > 0];
    }

    private function isStaff(User $user): bool
    {
        return array_intersect($user->roleNames(), ['admin', 'manager']) !== [];
    }
}
