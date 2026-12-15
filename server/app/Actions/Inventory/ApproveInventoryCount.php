<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AdjustmentReason;
use App\Enums\AuditEvent;
use App\Enums\CountStatus;
use App\Enums\MovementType;
use App\Exceptions\ApiException;
use App\Models\InventoryAdjustment;
use App\Models\InventoryCount;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Approve a count and post its discrepancies (V4 §13).
 *
 * The only path from pending_approval to completed. Every counted difference
 * becomes an InventoryAdjustment (reason "count") plus an immutable ledger
 * movement through the engine — the count table itself never touches balances,
 * and the full history (expected / counted / adjustment link) survives. The
 * engine's available ≥ 0 guard means approving a shrink can never strand an
 * active reservation (§11 / §13). Idempotent per line under
 * "count:{id}:line:{itemId}", so a retried approval never posts twice.
 */
final class ApproveInventoryCount
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{count: InventoryCount, adjustments: int} */
    public function handle(User $actor, InventoryCount $count, ?int $expectedVersion = null): array
    {
        $result = $this->engine->run(function () use ($actor, $count, $expectedVersion) {
            /** @var InventoryCount $fresh */
            $fresh = InventoryCount::query()->whereKey($count->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status !== CountStatus::PendingApproval) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $warehouse = Warehouse::query()->findOrFail($fresh->warehouse_id);
            $items = $fresh->items()->whereNotNull('counted_qty')->get();

            $withDifference = $items->filter(
                fn ($item): bool => ! Qty::isZero(Qty::sub((string) $item->counted_qty, (string) $item->expected_qty)),
            );

            // Deterministic multi-row lock order before any write (§09).
            $this->engine->prewarm($withDifference->map(fn ($item): array => [
                'type' => (string) $item->sellable_type,
                'id' => (int) $item->sellable_id,
                'warehouse_id' => (int) $warehouse->id,
            ])->values()->all());

            $adjustments = 0;
            foreach ($withDifference as $item) {
                $delta = Qty::sub((string) $item->counted_qty, (string) $item->expected_qty);
                $sellable = $this->sellables->resolve((string) $item->sellable_type, (int) $item->sellable_id);

                $applied = $this->engine->apply($sellable, $warehouse, Qty::isNegative($delta) ? MovementType::AdjustmentOut : MovementType::AdjustmentIn, $delta, [
                    'reference_type' => 'count',
                    'reference_id' => $fresh->id,
                    'reference_number' => $fresh->reference_number,
                    'reason' => AdjustmentReason::Count->value,
                    'note' => __('inventory.counts.approved_difference', ['reference' => $fresh->reference_number]),
                    'idempotency_key' => "count:{$fresh->id}:line:{$item->id}",
                    'actor' => $actor,
                ]);

                if (! $applied['replayed']) {
                    $adjustment = InventoryAdjustment::query()->create([
                        'warehouse_id' => $warehouse->id,
                        'sellable_type' => $sellable['type'],
                        'sellable_id' => $sellable['id'],
                        'product_id' => $sellable['product']->id,
                        'variant_id' => $sellable['variant']?->id,
                        'delta_qty' => $delta,
                        'reason' => AdjustmentReason::Count,
                        'note' => $fresh->reference_number,
                        'movement_id' => $applied['movement']->id,
                        'actor_id' => $actor->id,
                    ]);

                    $item->forceFill(['adjustment_id' => $adjustment->id])->save();
                }
                $adjustments++;
            }

            $fresh->forceFill([
                'status' => CountStatus::Completed,
                'approved_by' => $actor->id,
                'approved_at' => now(),
                'completed_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            return ['count' => $fresh, 'adjustments' => $adjustments, 'productIds' => $withDifference
                ->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all()];
        });

        // Completion is always auditable, even when the count matched exactly.
        $this->emit(
            $this->request,
            AuditEvent::CountCompleted,
            'count.completed',
            'count',
            (string) $result['count']->id,
            $result['productIds'],
            $actor,
            hint: ['status' => CountStatus::Completed->value],
            changedFields: ['status', 'onHand'],
            auditMeta: [
                'reference_number' => $result['count']->reference_number,
                'warehouse_id' => $result['count']->warehouse_id,
                'adjustments' => $result['adjustments'],
            ],
        );

        if ($result['productIds'] !== []) {
            // Differences can raise or lower availability per product; exact
            // tokens would be speculative, so the storefront refetches (§21).
            $this->publishInventory($result['productIds'], $actor, hint: ['action' => 'count.approve', 'count_id' => (string) $result['count']->id]);
            $this->publishAvailability($this->request, $result['productIds'], $actor, 'unknown');
            $this->invalidateInventory($this->cache);
        }

        return ['count' => $result['count']->load('items'), 'adjustments' => $result['adjustments']];
    }
}
