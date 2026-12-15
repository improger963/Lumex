<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\TransferStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryTransfer;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\DocumentNumbers;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Draft a warehouse transfer (V4 §12).
 *
 * No stock moves yet — a draft only records intent. The two warehouses must be
 * distinct and active; quantities are positive decimal strings validated by the
 * Qty helper, and each line resolves through SellableItems so §04 identity
 * rules apply before anything is written.
 */
final class CreateTransfer
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{fromWarehouseId: int, toWarehouseId: int, notes?: ?string, lines: list<array{sellableType: string, sellableId: int|string, requestedQty: string|int|float}>}  $input
     * @return array{transfer: InventoryTransfer}
     */
    public function handle(User $actor, array $input): array
    {
        $fromId = (int) $input['fromWarehouseId'];
        $toId = (int) $input['toWarehouseId'];

        if ($fromId === $toId) {
            throw new ApiException(422, 'SAME_WAREHOUSE', __('inventory.errors.SAME_WAREHOUSE'));
        }

        if (empty($input['lines'])) {
            throw new ApiException(422, 'TRANSFER_LINES_REQUIRED', __('inventory.errors.TRANSFER_LINES_REQUIRED'));
        }

        $transfer = $this->engine->run(function () use ($actor, $input, $fromId, $toId) {
            $from = $this->activeWarehouse($fromId);
            $to = $this->activeWarehouse($toId);

            $transfer = InventoryTransfer::query()->create([
                'reference_number' => DocumentNumbers::next('TR', 'inventory_transfers'),
                'from_warehouse_id' => $from->id,
                'to_warehouse_id' => $to->id,
                'status' => TransferStatus::Draft,
                'notes' => $input['notes'] ?? null,
                'requested_by' => $actor->id,
            ]);

            foreach ($input['lines'] as $line) {
                $sellable = $this->sellables->resolve((string) $line['sellableType'], (int) $line['sellableId']);
                $qty = Qty::of($line['requestedQty']);

                if (! Qty::isPositive($qty)) {
                    throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
                }

                $transfer->items()->create([
                    'sellable_type' => $sellable['type'],
                    'sellable_id' => $sellable['id'],
                    'product_id' => $sellable['product']->id,
                    'variant_id' => $sellable['variant']?->id,
                    'requested_qty' => $qty,
                ]);
            }

            return $transfer->load('items');
        });

        $this->emit(
            $this->request,
            AuditEvent::TransferCreated,
            'transfer.updated',
            'transfer',
            (string) $transfer->id,
            $transfer->items->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all(),
            $actor,
            hint: ['status' => $transfer->status->value],
            changedFields: ['status'],
            auditMeta: [
                'reference_number' => $transfer->reference_number,
                'from_warehouse_id' => $transfer->from_warehouse_id,
                'to_warehouse_id' => $transfer->to_warehouse_id,
                'lines' => $transfer->items->count(),
            ],
        );

        return ['transfer' => $transfer];
    }

    private function activeWarehouse(int $id): Warehouse
    {
        $warehouse = Warehouse::query()->active()->find($id);

        return $warehouse ?? throw new ApiException(422, 'WAREHOUSE_INACTIVE', __('inventory.errors.WAREHOUSE_INACTIVE'));
    }
}
