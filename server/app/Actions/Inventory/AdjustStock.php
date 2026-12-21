<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AdjustmentReason;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Exceptions\ApiException;
use App\Models\InventoryAdjustment;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * The only manual write path into stock (V4 §11).
 *
 * Direct balance editing is structurally impossible: every adjustment becomes
 * an InventoryAdjustment record plus an immutable ledger movement through the
 * engine, with a mandatory reason, the responsible actor and an optional
 * document reference. The engine's available ≥ 0 rule means an adjustment can
 * never invalidate active reservations (§11). Opening balances use the same
 * path so imported/first stock still rides the ledger (§27).
 */
final class AdjustStock
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{reason: string, quantity: string|int|float, note?: ?string, documentPath?: ?string, unitCost?: ?int, currency?: ?string, idempotencyKey?: ?string, movementType?: MovementType}  $input
     * @return array{adjustment: InventoryAdjustment, replayed: bool}
     */
    public function handle(
        User $actor,
        Warehouse $warehouse,
        string $sellableType,
        int $sellableId,
        array $input,
    ): array {
        $reason = AdjustmentReason::tryFrom((string) $input['reason'])
            ?? throw new ApiException(422, 'INVALID_REASON', __('inventory.errors.INVALID_ADJUSTMENT_REASON'));

        if ($reason === AdjustmentReason::Other && trim((string) ($input['note'] ?? '')) === '') {
            throw new ApiException(422, 'NOTE_REQUIRED', __('inventory.errors.ADJUSTMENT_NOTE_REQUIRED'));
        }

        // §21 / §22 — only ACTIVE warehouses hold sellable stock. A deactivated
        // warehouse is the archive off-ramp: stock written there is invisible to
        // the storefront and to the order allocation, so accepting the write
        // would answer a false success ("received" for stock nobody can buy).
        // Every other stock write path already refuses an inactive warehouse
        // (goods receipt, transfer in/out, opening-balance import, supplier
        // return) — the manual adjustment path now matches them.
        if (! $warehouse->is_active) {
            throw new ApiException(409, 'WAREHOUSE_INACTIVE', __('inventory.errors.WAREHOUSE_INACTIVE'));
        }

        // §11 / §19 — costs only attach where the actor may see costs at all.
        $unitCost = $input['unitCost'] ?? null;
        if ($unitCost !== null && ! $actor->canPermission('products.costPrice')) {
            throw new ApiException(403, 'FORBIDDEN', __('inventory.errors.COST_FORBIDDEN'));
        }

        $delta = Qty::of($input['quantity']);
        if (Qty::isZero($delta)) {
            throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
        }

        $type = $input['movementType']
            ?? ($reason === AdjustmentReason::Opening
                ? MovementType::Opening
                : ($delta[0] === '-' ? MovementType::AdjustmentOut : MovementType::AdjustmentIn));

        $sellable = $this->sellables->resolve($sellableType, $sellableId);

        $result = $this->engine->run(function () use ($actor, $warehouse, $sellable, $reason, $delta, $type, $input, $unitCost) {
            $applied = $this->engine->apply($sellable, $warehouse, $type, $delta, [
                'reference_type' => 'adjustment',
                'reason' => $reason->value,
                'note' => $input['note'] ?? null,
                'unit_cost_minor' => $unitCost,
                'currency' => $input['currency'] ?? 'AMD',
                'idempotency_key' => $input['idempotencyKey'] ?? null,
                'actor' => $actor,
            ]);

            if ($applied['replayed']) {
                /** @var InventoryAdjustment */
                $existing = InventoryAdjustment::query()
                    ->where('idempotency_key', $input['idempotencyKey'])
                    ->firstOrFail();

                return $applied + ['adjustment' => $existing];
            }

            $adjustment = InventoryAdjustment::query()->create([
                'warehouse_id' => $warehouse->id,
                'sellable_type' => $sellable['type'],
                'sellable_id' => $sellable['id'],
                'product_id' => $sellable['product']->id,
                'variant_id' => $sellable['variant']?->id,
                'delta_qty' => $delta,
                'reason' => $reason,
                'note' => $input['note'] ?? null,
                'document_path' => $input['documentPath'] ?? null,
                'movement_id' => $applied['movement']->id,
                'actor_id' => $actor->id,
                'idempotency_key' => $input['idempotencyKey'] ?? null,
            ]);

            // The ledger row stays untouched after insert (§08); the adjustment
            // carries the cross-reference (movement_id) instead.
            return $applied + ['adjustment' => $adjustment];
        });

        if (! $result['replayed']) {
            $productId = (string) $sellable['product']->id;
            $this->emit(
                $this->request,
                AuditEvent::StockAdjusted,
                'stock.adjusted',
                'inventory',
                (string) $result['movement']->id,
                [$productId],
                $actor,
                hint: [],
                changedFields: ['onHand'],
                // Cost amounts never enter audit metadata verbatim (§19 / §24);
                // only the boolean "costed" flag is safe.
                auditMeta: [
                    'warehouse_id' => $warehouse->id,
                    'sellable' => "{$sellable['type']}:{$sellable['id']}",
                    'reason' => $reason->value,
                    'quantity' => $delta,
                    'costed' => $unitCost !== null,
                ],
            );

            $this->publishInventory(
                [$productId],
                $actor,
                hint: ['action' => 'adjust', 'adjustment_id' => (string) $result['adjustment']->id],
            );

            $this->publishAvailability(
                $this->request,
                [$productId],
                $actor,
                $this->availabilityToken($result['balance']),
            );

            $this->invalidateInventory($this->cache);
        }

        return ['adjustment' => $result['adjustment'], 'replayed' => $result['replayed']];
    }
}
