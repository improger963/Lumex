<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\ReservationStatus;
use App\Models\InventoryReservation;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Idempotent expiry sweep (V4 §10).
 *
 * Driven by the scheduler (every few minutes) through a queued job: expired
 * active reservations release their fenced units one by one, each under the
 * deterministic key "reservation:{id}:expired", so re-running the sweep — or
 * crashing halfway — never double-releases. Returns counters for logging.
 */
final class ExpireDueReservations
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{expired: int, skipped: int} */
    public function handle(): array
    {
        $due = InventoryReservation::query()->dueForExpiry()->orderBy('id')->limit(500)->get();
        $expired = 0;
        $skipped = 0;
        $productIds = [];

        foreach ($due as $reservation) {
            DB::transaction(function () use ($reservation, &$expired, &$skipped, &$productIds): void {
                // Re-check under the row lock: it may have settled meanwhile.
                /** @var InventoryReservation $fresh */
                $fresh = InventoryReservation::query()->whereKey($reservation->id)->lockForUpdate()->first();
                if ($fresh === null || $fresh->status !== ReservationStatus::Active) {
                    $skipped++;

                    return;
                }

                $warehouse = Warehouse::query()->find($fresh->warehouse_id);
                if ($warehouse === null) {
                    $skipped++;

                    return;
                }

                $sellable = $this->sellables->resolve((string) $fresh->sellable_type, (int) $fresh->sellable_id);
                $applied = $this->engine->apply($sellable, $warehouse, MovementType::ReservationReleased, (string) $fresh->quantity, [
                    'reference_type' => 'reservation',
                    'reference_id' => (string) $fresh->id,
                    'reason' => 'expiry',
                    'idempotency_key' => "reservation:{$fresh->id}:expired",
                ]);

                $fresh->forceFill(['status' => ReservationStatus::Expired, 'expired_at' => now()])->save();
                $this->bumpVersion($fresh);

                $productIds[] = (string) $sellable['product']->id;
                $expired += $applied['replayed'] ? 0 : 1;
            });
        }

        if ($expired > 0) {
            $this->emit(
                $this->request,
                AuditEvent::ReservationExpired,
                'reservation.expired',
                'reservation',
                null,
                array_values(array_unique($productIds)),
                null,
                hint: ['count' => $expired],
                changedFields: ['reserved'],
                auditMeta: ['count' => $expired],
            );

            // Availability only goes UP on expiry; per-product tokens would be
            // speculative, so the storefront refetches (unknown = refetch-safe).
            $this->publishInventory(array_values(array_unique($productIds)), null, hint: ['action' => 'reservation.expire', 'count' => $expired]);
            $this->publishAvailability($this->request, array_values(array_unique($productIds)), null, 'unknown');
            $this->invalidateInventory($this->cache);
        }

        return ['expired' => $expired, 'skipped' => $skipped];
    }
}
