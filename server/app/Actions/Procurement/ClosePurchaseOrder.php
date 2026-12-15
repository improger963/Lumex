<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Close a purchase order (V4 §16).
 *
 * Closing states that the commercial document is finished — after full receipt
 * or with short delivery accepted deliberately. Closing moves no stock; any
 * future correction posts through a new receipt or a supplier return, never by
 * reopening the closed document.
 */
final class ClosePurchaseOrder
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{order: PurchaseOrder} */
    public function handle(User $actor, PurchaseOrder $order, ?string $note = null, ?int $expectedVersion = null): array
    {
        $result = DB::transaction(function () use ($actor, $order, $note, $expectedVersion) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if (! in_array($fresh->status, [
                PurchaseOrderStatus::Approved,
                PurchaseOrderStatus::Ordered,
                PurchaseOrderStatus::PartiallyReceived,
                PurchaseOrderStatus::Received,
            ], true)) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $previous = $fresh->status;

            $fresh->forceFill([
                'status' => PurchaseOrderStatus::Closed,
                'closed_by' => $actor->id,
                'closed_at' => now(),
                'notes' => trim((string) $note) !== ''
                    ? trim($fresh->notes."\n".(string) $note)
                    : $fresh->notes,
            ])->save();
            $this->bumpVersion($fresh);

            // Short delivery: drop the informational incoming hint for the
            // quantity that will never arrive (§06).
            $warehouse = Warehouse::query()->find($fresh->warehouse_id);
            if ($warehouse !== null) {
                foreach ($fresh->items()->get() as $item) {
                    $remaining = $item->outstandingQty();
                    if (Qty::isPositive($remaining) && ! $previous->isTerminal()) {
                        $this->engine->adjustIncoming(
                            ['type' => (string) $item->sellable_type, 'id' => (int) $item->sellable_id],
                            $warehouse,
                            Qty::negate($remaining),
                        );
                    }
                }
            }

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderClosed,
            'purchase_order.updated',
            'purchase_order',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => PurchaseOrderStatus::Closed->value],
            changedFields: ['status'],
            auditMeta: ['po_number' => $result->po_number],
        );

        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $result->load('items')];
    }
}
