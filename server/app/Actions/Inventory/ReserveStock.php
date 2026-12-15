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
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Reserve stock for a future cart/checkout flow (V4 §10).
 *
 * Availability validation is transactional — the engine only lets the reserved
 * column grow while available (on_hand − reserved) stays ≥ 0, so two concurrent
 * reservations can never oversell. Ownership, warehouse allocation, an
 * optional reference and a configurable expiry all live on the reservation;
 * merely viewing a product never calls this path (§10).
 */
final class ReserveStock
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{quantity: string|int, expiresInSeconds?: ?int, referenceType?: ?string, referenceId?: ?string}  $input
     */
    public function handle(
        User $actor,
        Warehouse $warehouse,
        string $sellableType,
        int $sellableId,
        array $input,
    ): array {
        $qty = Qty::of($input['quantity']);
        if (! Qty::isPositive($qty)) {
            throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
        }

        $sellable = $this->sellables->resolve($sellableType, $sellableId);
        $ttl = (int) ($input['expiresInSeconds'] ?? config('lumex.inventory.reservation_ttl', 900));
        $ttl = max(60, min($ttl, (int) config('lumex.inventory.reservation_ttl_max', 86_400)));

        $result = $this->engine->run(function () use ($actor, $warehouse, $sellable, $qty, $input, $ttl) {
            $applied = $this->engine->apply($sellable, $warehouse, MovementType::ReservationCreated, $qty, [
                'reference_type' => 'reservation',
                'idempotency_key' => $input['idempotencyKey'] ?? null,
                'actor' => $actor,
            ]);

            if ($applied['replayed']) {
                /** @var InventoryReservation */
                $existing = InventoryReservation::query()
                    ->where('reference_type', $input['referenceType'] ?? 'admin')
                    ->where('reference_id', $input['referenceId'] ?? null)
                    ->firstOrFail();

                return ['reservation' => $existing, 'sellable' => $sellable] + $applied;
            }

            $reservation = InventoryReservation::query()->create([
                'uuid' => (string) Str::uuid(),
                'sellable_type' => $sellable['type'],
                'sellable_id' => $sellable['id'],
                'product_id' => $sellable['product']->id,
                'variant_id' => $sellable['variant']?->id,
                'warehouse_id' => $warehouse->id,
                'quantity' => $qty,
                'status' => ReservationStatus::Active,
                'reference_type' => $input['referenceType'] ?? 'admin',
                'reference_id' => $input['referenceId'] ?? null,
                'user_id' => $actor->id,
                'expires_at' => now()->addSeconds($ttl),
            ]);

            return ['reservation' => $reservation, 'sellable' => $sellable] + $applied;
        });

        if (! $result['replayed']) {
            $this->emit(
                $this->request,
                AuditEvent::ReservationCreated,
                'reservation.created',
                'reservation',
                (string) $result['reservation']->id,
                [(string) $result['sellable']['product']->id],
                $actor,
                hint: [],
                changedFields: ['reserved'],
                auditMeta: [
                    'warehouse_id' => $warehouse->id,
                    'quantity' => (string) $result['reservation']->quantity,
                    'expires_at' => (string) $result['reservation']->expires_at,
                ],
            );

            $this->invalidateInventory($this->cache);
        }

        return ['reservation' => $result['reservation'], 'replayed' => $result['replayed']];
    }
}
