<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\TransferStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\InventoryTransfer;
use App\Models\InventoryTransferItem;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Dispatch an approved transfer (V4 §12).
 *
 * Physically leaves the source warehouse through the engine — one
 * TransferDispatch ledger movement per line under the deterministic key
 * "transfer:{id}:dispatch:{itemId}", so a retried dispatch never double-issues.
 * The engine's available ≥ 0 rule means dispatch can never strand reserved
 * units (§06 / §10). In-transit stock lives only on the item rows
 * (dispatched − received); the destination learns nothing until receipt (§12).
 * Dispatch records the source moving average on the movement so receipt can
 * carry the cost across unchanged (§19).
 */
final class DispatchTransfer
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{lines?: array<int|string, string|int|float>, version?: ?int}  $input  item id => dispatched qty (defaults to full requested)
     * @return array{transfer: InventoryTransfer}
     */
    public function handle(User $actor, InventoryTransfer $transfer, array $input = []): array
    {
        $result = $this->engine->run(function () use ($actor, $transfer, $input) {
            /** @var InventoryTransfer $fresh */
            $fresh = InventoryTransfer::query()->whereKey($transfer->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $input['version'] ?? null);

            if ($fresh->status !== TransferStatus::Approved) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $source = Warehouse::query()->active()->findOrFail($fresh->from_warehouse_id);
            $items = $fresh->items()->get();

            $plan = [];
            foreach ($items as $item) {
                $requested = (string) $item->requested_qty;
                $qty = isset($input['lines'][$item->id])
                    ? Qty::of($input['lines'][$item->id])
                    : $requested;

                if (Qty::lte($qty, '0')) {
                    continue;
                }
                if (Qty::gt($qty, $requested)) {
                    throw new ApiException(422, 'DISPATCH_OVER_REQUESTED', __('inventory.errors.DISPATCH_OVER_REQUESTED'));
                }

                $plan[] = ['item' => $item, 'qty' => $qty];
            }

            if ($plan === []) {
                throw new ApiException(422, 'NOTHING_TO_DISPATCH', __('inventory.errors.NOTHING_TO_DISPATCH'));
            }

            // Deterministic multi-row lock order (§09).
            $this->engine->prewarm(array_map(
                fn (array $p): array => [
                    'type' => (string) $p['item']->sellable_type,
                    'id' => (int) $p['item']->sellable_id,
                    'warehouse_id' => (int) $source->id,
                ],
                $plan,
            ));

            foreach ($plan as $p) {
                /** @var InventoryTransferItem $item */
                $item = $p['item'];
                $sellable = $this->sellables->resolve((string) $item->sellable_type, (int) $item->sellable_id);

                // §19 — transfers preserve cost: snapshot the source average.
                $sourceBalance = InventoryBalance::query()
                    ->forSellable((string) $item->sellable_type, (int) $item->sellable_id)
                    ->where('warehouse_id', $source->id)
                    ->first();

                $this->engine->apply($sellable, $source, MovementType::TransferDispatch, Qty::negate($p['qty']), [
                    'reference_type' => 'transfer_item',
                    'reference_id' => $item->id,
                    'reference_number' => $fresh->reference_number,
                    'unit_cost_minor' => $sourceBalance?->avg_cost_minor,
                    'currency' => $sourceBalance?->currency,
                    'idempotency_key' => "transfer:{$fresh->id}:dispatch:{$item->id}",
                    'actor' => $actor,
                ]);

                $item->forceFill(['dispatched_qty' => Qty::add((string) $item->dispatched_qty, $p['qty'])])->save();
            }

            $fresh->forceFill([
                'status' => TransferStatus::Dispatched,
                'dispatched_by' => $actor->id,
                'dispatched_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $productIds = $result->items->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all();

        $this->emit(
            $this->request,
            AuditEvent::TransferDispatched,
            'transfer.updated',
            'transfer',
            (string) $result->id,
            $productIds,
            $actor,
            hint: ['status' => TransferStatus::Dispatched->value],
            changedFields: ['status', 'onHand'],
            auditMeta: ['reference_number' => $result->reference_number],
        );

        // Multi-line, multi-warehouse movement: per-product tokens would be
        // speculative, so the storefront refetches (§21 refetch-safe).
        $this->publishInventory($productIds, $actor, hint: ['action' => 'transfer.dispatch', 'transfer_id' => (string) $result->id]);
        $this->publishAvailability($this->request, $productIds, $actor, 'unknown');
        $this->invalidateInventory($this->cache);

        return ['transfer' => $result->load('items')];
    }
}
