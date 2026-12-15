<?php

namespace App\Services\Inventory;

use App\Enums\MovementType;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\Warehouse;
use App\Support\Qty;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * The authoritative inventory engine (Backend V4 §06 / §08 / §09).
 *
 * Single responsibility: mutate a balance and append its ledger row inside the
 * SAME database transaction, under lockForUpdate, with MySQL as the only truth.
 * Every higher operation (receive, issue, reserve, adjust, transfer, receipt,
 * return, count approval, import) funnels through apply() so the invariants
 * hold everywhere and are never duplicated in controllers:
 *
 *   • available = on_hand − reserved, always ≥ 0 (§06);
 *   • no physical movement may drive on_hand or reserved negative;
 *   • indivisible units reject fractional quantities (§07);
 *   • idempotency_key replays instead of double-posting (§09);
 *   • movements are immutable; mistakes are compensated, never rewritten (§08);
 *   • moving weighted-average cost updates on inbound only, transfers carry
 *     the source average across (§19).
 *
 * Callers MUST invoke apply() inside run() (or their own transaction). For
 * multi-balance operations (transfers) prewarm() the rows and apply in
 * ascending balance-id order so two opposite transfers never deadlock (§09).
 */
final class InventoryEngine
{
    private const MAX_ATTEMPTS = 4;

    public function __construct(private readonly SellableItems $sellables) {}

    /**
     * Transaction wrapper with bounded deadlock/lock-timeout retries (§09).
     *
     * @template T
     *
     * @param  callable():T  $work
     * @return T
     */
    public function run(callable $work): mixed
    {
        $attempt = 0;

        while (true) {
            try {
                return DB::transaction($work);
            } catch (QueryException $e) {
                if (! $this->isLockConflict($e) || ++$attempt >= self::MAX_ATTEMPTS) {
                    throw $e;
                }
                usleep(40_000 * $attempt);
            }
        }
    }

    /**
     * Ensure the balance rows for a set of (type,id,warehouse) specs exist and
     * return them sorted by primary key — the deterministic lock order (§09).
     *
     * @param  list<array{type: string, id: int, warehouse_id: int}>  $specs
     * @return list<int>
     */
    public function prewarm(array $specs): array
    {
        $ids = [];
        foreach ($specs as $spec) {
            $ids[] = $this->ensureBalance($spec['type'], $spec['id'], $spec['warehouse_id'])->id;
        }
        sort($ids);

        return $ids;
    }

    /**
     * Apply one ledger movement plus its balance update. Must run inside a
     * transaction; the balance row is re-read with lockForUpdate.
     *
     * @param  array{type: string, id: int, product: Product, variant: ?ProductVariant, unit: string}  $sellable
     * @param  array{reference_type?: string, reference_id?: string|int, reference_number?: string, reason?: string, note?: string, unit_cost_minor?: ?int, currency?: string, idempotency_key?: ?string, actor?: ?User}  $opts
     * @return array{movement: InventoryMovement, balance: InventoryBalance, replayed: bool}
     */
    public function apply(
        array $sellable,
        Warehouse $warehouse,
        MovementType $type,
        string $quantity,
        array $opts = [],
    ): array {
        $key = $opts['idempotency_key'] ?? null;
        if ($key !== null) {
            $existing = InventoryMovement::query()->where('idempotency_key', $key)->first();
            if ($existing !== null) {
                // Replay: return the original ledger row untouched (§09).
                $balance = InventoryBalance::query()
                    ->where('sellable_type', $existing->sellable_type)
                    ->where('sellable_id', $existing->sellable_id)
                    ->where('warehouse_id', $existing->warehouse_id)
                    ->firstOrFail();

                return ['movement' => $existing, 'balance' => $balance, 'replayed' => true];
            }
        }

        $qty = Qty::of($quantity);
        $this->guardUnit($sellable['unit'], $type, $qty);

        $balance = $this->lockBalance($sellable['type'], $sellable['id'], (int) $warehouse->id);

        $onHandBefore = (string) $balance->on_hand_qty;
        $reservedBefore = (string) $balance->reserved_qty;

        [$onHandDelta, $reservedDelta] = $this->deltas($type, $qty);

        $onHandAfter = Qty::add($onHandBefore, $onHandDelta);
        $reservedAfter = Qty::add($reservedBefore, $reservedDelta);

        // §06 — no invalid negative balances, never available below zero.
        if (Qty::isNegative($onHandAfter)) {
            throw new ApiException(409, 'NEGATIVE_STOCK', __('inventory.errors.NEGATIVE_STOCK'));
        }
        if (Qty::isNegative($reservedAfter)) {
            throw new ApiException(409, 'NEGATIVE_RESERVATION', __('inventory.errors.NEGATIVE_RESERVATION'));
        }
        if (Qty::isNegative(Qty::sub($onHandAfter, $reservedAfter))) {
            throw new ApiException(409, 'INSUFFICIENT_STOCK', __('inventory.errors.INSUFFICIENT_STOCK'));
        }

        $movement = InventoryMovement::query()->create([
            'sellable_type' => $sellable['type'],
            'sellable_id' => $sellable['id'],
            'product_id' => $sellable['product']->id,
            'variant_id' => $sellable['variant']?->id,
            'warehouse_id' => $warehouse->id,
            'type' => $type,
            'is_physical' => $type->isPhysical(),
            'quantity' => $type->isPhysical() ? $onHandDelta : $reservedDelta,
            'on_hand_before' => $onHandBefore,
            'on_hand_after' => $onHandAfter,
            'reserved_before' => $reservedBefore,
            'reserved_after' => $reservedAfter,
            'unit_cost_minor' => $opts['unit_cost_minor'] ?? null,
            'currency' => ($opts['unit_cost_minor'] ?? null) !== null ? ($opts['currency'] ?? null) : null,
            'reference_type' => $opts['reference_type'] ?? null,
            'reference_id' => isset($opts['reference_id']) ? (string) $opts['reference_id'] : null,
            'reference_number' => $opts['reference_number'] ?? null,
            'actor_id' => ($opts['actor'] ?? null)?->id,
            'reason' => $opts['reason'] ?? null,
            'note' => $opts['note'] ?? null,
            'idempotency_key' => $key,
            'created_at' => now(),
        ]);

        $balance->on_hand_qty = $onHandAfter;
        $balance->reserved_qty = $reservedAfter;

        // §19 — moving weighted average updates only on verified inbound.
        $unitCost = $opts['unit_cost_minor'] ?? null;
        if ($unitCost !== null && Qty::isPositive($onHandDelta)) {
            $balance->avg_cost_minor = $this->weightedAverage(
                $onHandBefore, $balance->avg_cost_minor !== null ? (string) $balance->avg_cost_minor : null,
                $onHandDelta, (string) $unitCost,
            );
            $balance->cost_verified_at = now();
            $balance->currency = $opts['currency'] ?? $balance->currency ?: 'AMD';
        }

        $balance->version = (int) $balance->version + 1;
        $balance->save();

        return ['movement' => $movement, 'balance' => $balance, 'replayed' => false];
    }

    /**
     * Reverse an eligible movement with a compensating entry (§09). Reserved
     * holds/consumptions are settled through their own lifecycle instead.
     *
     * @return array{movement: InventoryMovement, balance: InventoryBalance, replayed: bool}
     */
    public function reverse(
        array $sellable,
        InventoryMovement $original,
        ?User $actor,
        string $note,
        ?string $idempotencyKey = null,
    ): array {
        if (! $original->is_physical) {
            throw new ApiException(422, 'NOT_REVERSIBLE', __('inventory.errors.NOT_REVERSIBLE'));
        }

        $warehouse = Warehouse::query()->findOrFail($original->warehouse_id);
        $compensating = $original->type->compensatingType();
        $quantity = Qty::negate((string) $original->quantity);

        return $this->apply($sellable, $warehouse, $compensating, $quantity, [
            'reference_type' => 'movement',
            'reference_id' => $original->id,
            'reference_number' => $original->reference_number,
            'reason' => 'reversal',
            'note' => $note,
            'actor' => $actor,
            'idempotency_key' => $idempotencyKey,
        ]);
    }

    /**
     * Maintain the informational incoming_qty column (§06: incoming ≠ physical
     * and never feeds availability). Kept under the same row lock discipline;
     * floored at zero because late cancellations may race expectations.
     */
    public function adjustIncoming(array $sellable, Warehouse $warehouse, string $delta): void
    {
        $balance = $this->lockBalance($sellable['type'], (int) $sellable['id'], (int) $warehouse->id);
        $next = Qty::add((string) $balance->incoming_qty, Qty::of($delta));

        $balance->forceFill(['incoming_qty' => Qty::isNegative($next) ? '0.000' : $next])->save();
    }

    /** Column deltas implied by a movement type (§08). */
    private function deltas(MovementType $type, string $qty): array
    {
        return match ($type) {
            // quantity is the signed on-hand delta for physical types.
            MovementType::ReservationCreated => ['0', Qty::abs($qty)],
            MovementType::ReservationReleased => ['0', Qty::negate(Qty::abs($qty))],
            MovementType::ReservationConsumed => [Qty::negate(Qty::abs($qty)), Qty::negate(Qty::abs($qty))],
            default => [$qty, '0'],
        };
    }

    /** Fractional quantities are impossible on indivisible units (§07). */
    private function guardUnit(string $unit, MovementType $type, string $qty): void
    {
        if ($type === MovementType::ReservationConsumed) {
            // Both tracked columns move together; the reservation itself already
            // validated integrality when it was created.
            return;
        }

        if ($this->sellables->isIndivisible($unit) && ! Qty::isInteger($qty)) {
            throw new ApiException(422, 'FRACTIONAL_NOT_ALLOWED', __('inventory.errors.FRACTIONAL_NOT_ALLOWED'));
        }
    }

    private function ensureBalance(string $type, int $id, int $warehouseId): InventoryBalance
    {
        $balance = InventoryBalance::query()
            ->where('sellable_type', $type)
            ->where('sellable_id', $id)
            ->where('warehouse_id', $warehouseId)
            ->first();

        if ($balance !== null) {
            return $balance;
        }

        // The pair identity columns mirror the product/variant FKs (§04).
        $sellable = $this->sellables->resolve($type, $id);

        try {
            return InventoryBalance::query()->create([
                'sellable_type' => $type,
                'sellable_id' => $id,
                'product_id' => $sellable['product']->id,
                'variant_id' => $sellable['variant']?->id,
                'warehouse_id' => $warehouseId,
                'on_hand_qty' => '0.000',
                'reserved_qty' => '0.000',
                'incoming_qty' => '0.000',
            ]);
        } catch (QueryException $e) {
            // Lost an insert race to the unique key — the row exists, re-read.
            if ($this->isDuplicateKey($e)) {
                /** @var InventoryBalance */
                return InventoryBalance::query()
                    ->where('sellable_type', $type)
                    ->where('sellable_id', $id)
                    ->where('warehouse_id', $warehouseId)
                    ->firstOrFail();
            }
            throw $e;
        }
    }

    private function lockBalance(string $type, int $id, int $warehouseId): InventoryBalance
    {
        $this->ensureBalance($type, $id, $warehouseId);

        /** @var InventoryBalance */
        return InventoryBalance::query()
            ->where('sellable_type', $type)
            ->where('sellable_id', $id)
            ->where('warehouse_id', $warehouseId)
            ->lockForUpdate()
            ->firstOrFail();
    }

    /**
     * Moving weighted average on inbound receipts (§19), integer minor units.
     * Unverified (NULL) previous cost adopts the first verified receipt cost;
     * costs are never invented for imported stock without a verified price.
     */
    private function weightedAverage(string $onHandBefore, ?string $avgBefore, string $inQty, string $unitCost): int
    {
        if ($avgBefore === null || Qty::lte($onHandBefore, '0')) {
            return (int) $unitCost;
        }

        $value = Qty::add(Qty::mul($onHandBefore, $avgBefore), Qty::mul($inQty, $unitCost));
        $total = Qty::add($onHandBefore, $inQty);

        return (int) Qty::ceil(Qty::div($value, $total, 4));
    }

    private function isLockConflict(QueryException $e): bool
    {
        return (bool) preg_match('/(1213|1205|deadlock|lock wait timeout)/i', $e->getMessage());
    }

    private function isDuplicateKey(QueryException $e): bool
    {
        return (bool) preg_match('/(1062|UNIQUE constraint failed|duplicate)/i', $e->getMessage());
    }
}
