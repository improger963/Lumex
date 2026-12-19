<?php

namespace App\Actions\Order;

use App\Enums\MovementType;
use App\Models\ReturnDisposition;
use App\Models\ReturnRequest;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Finance\Integration\ReceivableLedger;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * V8.3.2 §2 — execute the restock of resellable returned goods and connect it to
 * FinanceEngine.
 *
 * Restocking was deliberately never implicit in V7 (ReturnEngine only records
 * dispositions). This action is the single authorized path that:
 *  1. moves physical stock back through InventoryEngine (the only inventory
 *     writer) as a CustomerReturn movement at the item's ORIGINAL cost snapshot,
 *  2. enqueues the matching COGS reversal (Dr inventory / Cr COGS) through
 *     ReceivableLedger → the posting outbox (§08 — unknown cost never posts).
 *
 * Idempotent per disposition row via deterministic inventory idempotency keys,
 * so a replayed restock can never double-count stock or COGS.
 */
final class RestockReturnItems
{
    public function __construct(
        private readonly InventoryEngine $inventory,
        private readonly SellableItems $sellables,
        private readonly ReceivableLedger $finance,
    ) {}

    /**
     * @param  list<int>  $dispositionIds  resellable disposition rows to restock
     * @return array{restocked: float, cost_minor: int, movements: list<int>}
     */
    public function execute(ReturnRequest $request, User $actor, array $dispositionIds, ?int $warehouseId = null): array
    {
        if (! in_array($request->status, ['under_inspection', 'completed'], true)) {
            throw new RuntimeException('restock_requires_inspected_return');
        }

        $warehouse = $warehouseId !== null
            ? Warehouse::query()->findOrFail($warehouseId)
            : Warehouse::query()->where('is_default', true)->where('is_active', true)->first()
                ?? Warehouse::query()->where('is_active', true)->orderBy('id')->firstOrFail();

        $dispositions = ReturnDisposition::query()
            ->whereIn('id', $dispositionIds)
            ->where('return_request_id', $request->id)
            ->where('disposition_type', 'resellable')
            ->with('item.orderItem')
            ->get();

        if ($dispositions->isEmpty()) {
            return ['restocked' => 0, 'cost_minor' => 0, 'movements' => []];
        }

        return DB::transaction(function () use ($request, $actor, $dispositions, $warehouse): array {
            $restockedQty = 0.0;
            $totalCost = 0;
            $movementIds = [];

            foreach ($dispositions as $disposition) {
                if ($disposition->restocked_at !== null) {
                    continue; // already executed — never restock a row twice
                }

                // Audit F22 defense — a disposition's return line must belong to
                // THIS RMA (legacy rows could otherwise drag in foreign costs).
                $returnItem = $disposition->item;
                if ($returnItem === null || (int) $returnItem->return_request_id !== (int) $request->id) {
                    Log::warning('Skipped restock of foreign return disposition', [
                        'return_request_id' => $request->id,
                        'disposition_id' => $disposition->id,
                    ]);

                    continue;
                }

                $orderItem = $returnItem->orderItem;
                if ($orderItem === null) {
                    continue;
                }

                $qty = (string) $disposition->quantity;
                $sellable = $this->sellables->resolve(
                    (string) $orderItem->sellable_type,
                    (int) $orderItem->sellable_id,
                );

                // Original issue cost from the immutable order snapshot (§08); when
                // unknown it stays null so neither avg-cost nor COGS is distorted.
                $unitCost = $orderItem->cost_minor !== null ? (int) $orderItem->cost_minor : null;

                $result = $this->inventory->apply($sellable, $warehouse, MovementType::CustomerReturn, $qty, [
                    'unit_cost_minor' => $unitCost,
                    'currency' => $unitCost !== null ? (string) $orderItem->currency : null,
                    'reference_type' => 'return_request',
                    'reference_id' => (string) $request->id,
                    'reference_number' => $request->rma_number,
                    'reason' => 'rma_restock',
                    'actor' => $actor,
                    'idempotency_key' => 'rma:'.$request->id.':disp:'.$disposition->id,
                ]);

                $disposition->forceFill([
                    'restocked_at' => now(),
                    'restocked_movement_id' => $result['movement']->id,
                ])->save();

                $restockedQty += (float) $qty;
                $movementIds[] = $result['movement']->id;

                // Audit F30 — one COGS reversal PER DISPOSITION with a stable
                // operation key. A running-total key collided whenever two
                // batches reached the same cumulative cost and silently dropped
                // a reversal; per-disposition keys are unique forever and the
                // replayed restock above can never re-post one.
                if ($unitCost !== null && $unitCost > 0) {
                    $dispositionCost = (int) round((float) $qty * $unitCost);
                    $totalCost += $dispositionCost;

                    $this->finance->onReturnRestocked(
                        $request,
                        $dispositionCost,
                        $actor,
                        'rma:'.$request->id.':restock_disp:'.$disposition->id,
                    );
                }
            }

            return ['restocked' => $restockedQty, 'cost_minor' => $totalCost, 'movements' => $movementIds];
        });
    }
}
