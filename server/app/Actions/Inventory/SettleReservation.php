<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\ReservationStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryReservation;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use Illuminate\Http\Request;

/**
 * Settle an active reservation (V4 §10).
 *
 * release  → returns the fenced units to available;
 * consume  → the units physically leave the shelf (order fulfillment later).
 * Both are idempotent per reservation row: a settled reservation replays with
 * no second movement, so retries after a crash cannot double-release.
 */
final class SettleReservation
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{reservation: InventoryReservation, replayed: bool} */
    public function handle(User $actor, InventoryReservation $reservation, string $to, ?string $idempotencyKey = null): array
    {
        if ($reservation->status !== ReservationStatus::Active) {
            // Re-running a settled transition is a no-op replay, never an error.
            return ['reservation' => $reservation, 'replayed' => true];
        }

        if (! in_array($to, ['released', 'consumed'], true)) {
            throw new ApiException(422, 'INVALID_TRANSITION', __('inventory.errors.INVALID_RESERVATION_TRANSITION'));
        }

        $warehouse = Warehouse::query()->findOrFail($reservation->warehouse_id);
        $sellable = $this->sellables->resolve((string) $reservation->sellable_type, (int) $reservation->sellable_id);
        $key = $idempotencyKey ?? "reservation:{$reservation->id}:{$to}";
        $status = ReservationStatus::from($to);
        $type = $to === 'consumed' ? MovementType::ReservationConsumed : MovementType::ReservationReleased;

        $result = $this->engine->run(function () use ($actor, $reservation, $warehouse, $sellable, $type, $key, $status, $to) {
            $applied = $this->engine->apply($sellable, $warehouse, $type, (string) $reservation->quantity, [
                'reference_type' => 'reservation',
                'reference_id' => (string) $reservation->id,
                'actor' => $actor,
                'idempotency_key' => $key,
            ]);

            $reservation->forceFill([
                'status' => $status,
                'released_at' => $to === 'released' ? now() : $reservation->released_at,
                'consumed_at' => $to === 'consumed' ? now() : $reservation->consumed_at,
            ])->save();
            $this->bumpVersion($reservation);

            return ['applied' => $applied, 'sellable' => $sellable];
        });

        if (! $result['applied']['replayed']) {
            $this->emit(
                $this->request,
                $to === 'consumed' ? AuditEvent::ReservationConsumed : AuditEvent::ReservationReleased,
                $to === 'consumed' ? 'reservation.consumed' : 'reservation.released',
                'reservation',
                (string) $reservation->id,
                [(string) $result['sellable']['product']->id],
                $actor,
                hint: [],
                changedFields: ['reserved'],
            );

            $this->publishInventory(
                [(string) $result['sellable']['product']->id],
                $actor,
                hint: ['action' => 'reservation.'.$to, 'reservation_id' => (string) $reservation->id],
                changedFields: $to === 'consumed' ? ['reserved', 'onHand'] : ['reserved'],
            );

            $this->publishAvailability(
                $this->request,
                [(string) $result['sellable']['product']->id],
                $actor,
                $to === 'released' ? 'in_stock' : 'unknown',
            );

            $this->invalidateInventory($this->cache);
        }

        return ['reservation' => $reservation->refresh(), 'replayed' => $result['applied']['replayed']];
    }
}
