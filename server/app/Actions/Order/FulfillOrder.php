<?php

namespace App\Actions\Order;

use App\Actions\Order\Concerns\OrderLifecycle;
use App\Actions\Order\Concerns\RecordsOrderMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\OrderAllocationStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\ReservationStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryReservation;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Fulfillment foundation (Backend V6 §28).
 *
 * Consumes the order's committed reservations through InventoryEngine — the ONLY
 * stock writer — so physical issue posts exactly one `reservation_consumed`
 * movement (reserved AND on-hand both drop; §23 "do not decrement twice"). A line
 * can never be over-picked: fulfillment is capped at the ordered quantity, and an
 * already-consumed allocation replays as a no-op.
 *
 * Partial fulfillment is supported at LINE granularity (pick a subset of items),
 * which is what the existing order/item contract allows; sub-line split picks and
 * carrier handoff belong to later phases (§28 "no carrier integrations").
 */
final class FulfillOrder
{
    use OrderLifecycle, RecordsOrderMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $inventory,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  list<int>|null  $itemIds  lines to fulfil (null = every open line)
     * @return array{order: Order, fulfilled_items: int}
     */
    public function handle(Order $order, ?User $actor = null, ?array $itemIds = null, ?int $expectedVersion = null): array
    {
        if ($order->status->isTerminal()) {
            throw new ApiException(422, 'CANNOT_FULFILL', __('orders.errors.CANNOT_FULFILL'), ['status' => $order->status->value]);
        }

        $this->guardVersion((int) $order->version, $expectedVersion);

        $result = $this->inventory->run(function () use ($order, $actor, $itemIds): array {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($order->getKey())->lockForUpdate()->firstOrFail();
            $locked->load(['items', 'allocations']);

            $fulfilled = 0;

            foreach ($locked->items as $item) {
                if ($itemIds !== null && ! in_array((int) $item->id, array_map(intval(...), $itemIds), true)) {
                    continue;
                }

                $outstanding = Qty::sub((string) $item->quantity, (string) $item->fulfilled_qty);
                if (Qty::lte($outstanding, '0')) {
                    continue; // already fully picked (§28)
                }

                $consumedHere = '0.000';

                foreach ($locked->allocations()->where('order_item_id', $item->id)->where('status', OrderAllocationStatus::Reserved->value)->get() as $allocation) {
                    $need = Qty::sub($outstanding, $consumedHere);
                    if (Qty::lte($need, '0')) {
                        break;
                    }

                    $take = Qty::gte((string) $allocation->quantity, $need) ? $need : (string) $allocation->quantity;

                    $sellable = $this->sellables->resolve((string) $allocation->sellable_type, (int) $allocation->sellable_id);

                    // One consumption movement — on_hand and reserved both drop.
                    // The movement carries the line's ORIGINAL acquisition
                    // cost snapshot so the issue cost is authoritative here and on the
                    // movement itself (avg-cost only moves on inbound, so recording the
                    // cost on a consumption is inert valuation-wise, never a rewrite).
                    $this->inventory->apply($sellable, MovementType::ReservationConsumed, $take, [
                        'unit_cost_minor' => $item->cost_minor !== null ? (int) $item->cost_minor : null,
                        'currency' => (string) $item->currency,
                        'reference_type' => 'order',
                        'reference_id' => (string) $locked->id,
                        'reference_number' => $locked->order_number,
                        'reason' => 'fulfillment',
                        'actor' => $actor,
                        'idempotency_key' => 'fulfill:'.$locked->id.':'.$allocation->id,
                    ]);

                    // §08 — the movement's ORIGINAL issue cost is the authoritative
                    // acquisition-cost snapshot the sales report aggregates; unknown
                    // cost stays null and is reported as unknown, never as zero.
                    $fullyDone = Qty::lte($take, (string) $allocation->quantity);
                    $allocation->forceFill([
                        'status' => OrderAllocationStatus::Consumed,
                        'consumed_at' => now(),
                    ])->save();

                    if ($fullyDone && $allocation->inventory_reservation_id !== null) {
                        InventoryReservation::query()
                            ->whereKey($allocation->inventory_reservation_id)
                            ->where('status', ReservationStatus::Active->value)
                            ->update(['status' => ReservationStatus::Consumed->value, 'consumed_at' => now()]);
                    }

                    $consumedHere = Qty::add($consumedHere, $take);
                }

                if (Qty::lte($consumedHere, '0')) {
                    // No reserved stock to consume for this line — cannot pick it.
                    throw new ApiException(409, 'NOT_RESERVED', __('orders.errors.NOT_RESERVED'), ['item_id' => $item->id]);
                }

                $item->forceFill(['fulfilled_qty' => Qty::add((string) $item->fulfilled_qty, $consumedHere)])->save();
                $fulfilled++;
            }

            $locked->refresh();
            $locked->load('items');
            $complete = $locked->items->every(fn (OrderItem $i): bool => Qty::gte((string) $i->fulfilled_qty, (string) $i->quantity));
            $any = $locked->items->contains(fn (OrderItem $i): bool => Qty::gt((string) $i->fulfilled_qty, '0'));

            $to = $complete ? OrderFulfillmentStatus::Fulfilled : ($any ? OrderFulfillmentStatus::PartiallyFulfilled : $locked->fulfillment_status);
            $from = $locked->fulfillment_status->value;

            $locked->forceFill(['fulfillment_status' => $to])->save();
            $this->bumpVersion($locked);

            $this->recordHistory(
                $locked,
                $this->request,
                'fulfillment',
                'fulfillment',
                $from,
                $to->value,
                $actor,
                reasonCode: 'fulfilled',
                metadata: ['items' => $fulfilled],
            );

            // Phase 03 — accounting posting retired with the double-entry console.
            // The issue movements above already carry the original acquisition-cost
            // snapshot, which is what the sales report reads; fulfilment needs no
            // journal and no open accounting period.

            return ['order' => $locked, 'fulfilled' => $fulfilled, 'status' => $to];
        });

        $this->emit(
            $this->request,
            AuditEvent::OrderFulfilled,
            'order.fulfilled',
            ['order' => (string) $order->id, 'order_number' => $order->order_number],
            $actor,
            targetType: 'order',
            targetId: (string) $order->id,
            hint: ['items' => $result['fulfilled'], 'fulfillment_status' => $result['status']->value],
            changedFields: ['fulfillment_status'],
            version: $result['order']->version,
            customerUserId: $order->user_id,
        );

        return ['order' => $result['order'], 'fulfilled_items' => $result['fulfilled']];
    }
}
