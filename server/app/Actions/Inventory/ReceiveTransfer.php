<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\MovementType;
use App\Enums\TransferStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryMovement;
use App\Models\InventoryTransfer;
use App\Models\InventoryTransferItem;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Receive dispatched goods at the destination (V4 §12).
 *
 * Partial and repeat receipts are first-class: each line may receive any
 * amount up to its outstanding in-transit quantity (dispatched − received),
 * never more. Every accepted line posts a TransferReceipt movement through the
 * engine carrying the dispatch-time source cost, so moving averages survive
 * the hop without recalculation (§19). The whole receipt session shares one
 * idempotency nonce — a retry with the same key replays instead of
 * double-receiving.
 */
final class ReceiveTransfer
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{lines: array<int|string, string|int|float>, idempotencyKey?: ?string, version?: ?int}  $input  item id => received qty
     * @return array{transfer: InventoryTransfer}
     */
    public function handle(User $actor, InventoryTransfer $transfer, array $input): array
    {
        if (empty($input['lines'])) {
            throw new ApiException(422, 'RECEIPT_LINES_REQUIRED', __('inventory.errors.RECEIPT_LINES_REQUIRED'));
        }

        $nonce = $input['idempotencyKey'] ?? (string) Str::uuid();

        $result = $this->engine->run(function () use ($actor, $transfer, $input, $nonce) {
            /** @var InventoryTransfer $fresh */
            $fresh = InventoryTransfer::query()->whereKey($transfer->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $input['version'] ?? null);

            if (! in_array($fresh->status, [TransferStatus::Dispatched, TransferStatus::PartiallyReceived], true)) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $destination = Warehouse::query()->active()->findOrFail($fresh->to_warehouse_id);
            $items = $fresh->items()->get()->keyBy('id');

            $plan = [];
            foreach ($input['lines'] as $itemId => $raw) {
                $item = $items->get((int) $itemId)
                    ?? throw new ApiException(422, 'RECEIPT_LINE_UNKNOWN', __('inventory.errors.RECEIPT_LINE_UNKNOWN'));

                $qty = Qty::of($raw);
                $outstanding = $item->inTransitQty();

                if (Qty::lte($qty, '0')) {
                    continue;
                }
                if (Qty::gt($qty, $outstanding)) {
                    throw new ApiException(422, 'RECEIPT_OVER_REMAINING', __('inventory.errors.RECEIPT_OVER_REMAINING'));
                }

                $plan[] = ['item' => $item, 'qty' => $qty];
            }

            if ($plan === []) {
                throw new ApiException(422, 'NOTHING_TO_RECEIVE', __('inventory.errors.NOTHING_TO_RECEIVE'));
            }

            // Deterministic multi-row lock order (§09).
            $this->engine->prewarm(array_map(
                fn (array $p): array => [
                    'type' => (string) $p['item']->sellable_type,
                    'id' => (int) $p['item']->sellable_id,
                    'warehouse_id' => (int) $destination->id,
                ],
                $plan,
            ));

            foreach ($plan as $p) {
                /** @var InventoryTransferItem $item */
                $item = $p['item'];
                $sellable = $this->sellables->resolve((string) $item->sellable_type, (int) $item->sellable_id);

                // §19 — cost rides across from the dispatch movement; absence
                // stays absence (never fabricate a destination cost).
                $dispatchCost = InventoryMovement::query()
                    ->where('reference_type', 'transfer_item')
                    ->where('reference_id', (string) $item->id)
                    ->where('type', MovementType::TransferDispatch)
                    ->orderByDesc('created_at')
                    ->value('unit_cost_minor');

                $this->engine->apply($sellable, $destination, MovementType::TransferReceipt, $p['qty'], [
                    'reference_type' => 'transfer_item',
                    'reference_id' => $item->id,
                    'reference_number' => $fresh->reference_number,
                    'unit_cost_minor' => $dispatchCost !== null ? (int) $dispatchCost : null,
                    'idempotency_key' => "transfer:{$fresh->id}:receive:{$item->id}:{$nonce}",
                    'actor' => $actor,
                ]);

                $item->forceFill(['received_qty' => Qty::add((string) $item->received_qty, $p['qty'])])->save();
            }

            $fullyReceived = $fresh->items()->get()->every->isFullyReceived();

            $fresh->forceFill([
                'status' => $fullyReceived ? TransferStatus::Received : TransferStatus::PartiallyReceived,
                'received_by' => $actor->id,
                'received_at' => $fullyReceived ? now() : $fresh->received_at,
            ])->save();
            $this->bumpVersion($fresh);

            return ['transfer' => $fresh, 'fullyReceived' => $fullyReceived];
        });

        $transfer = $result['transfer'];
        $productIds = $transfer->items->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all();

        $this->emit(
            $this->request,
            AuditEvent::TransferReceived,
            'transfer.updated',
            'transfer',
            (string) $transfer->id,
            $productIds,
            $actor,
            hint: ['status' => $transfer->status->value],
            changedFields: ['status', 'onHand'],
            auditMeta: [
                'reference_number' => $transfer->reference_number,
                'fully_received' => $result['fullyReceived'],
            ],
        );

        $this->publishInventory($productIds, $actor, hint: ['action' => 'transfer.receive', 'transfer_id' => (string) $transfer->id]);
        $this->publishAvailability($this->request, $productIds, $actor, 'unknown');
        $this->invalidateInventory($this->cache);

        return ['transfer' => $transfer->load('items')];
    }
}
