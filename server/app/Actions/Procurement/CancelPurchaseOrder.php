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
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Cancel a purchase order before goods arrive (V4 §16).
 *
 * Allowed until something has actually been received; once partial goods exist
 * the remaining quantity is closed instead (§17). Cancellation is a terminal
 * document state — no stock has moved on a receivable-but-uncancelled PO, so
 * no movements are written.
 */
final class CancelPurchaseOrder
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{order: PurchaseOrder} */
    public function handle(User $actor, PurchaseOrder $order, ?string $reason = null, ?int $expectedVersion = null): array
    {
        $result = DB::transaction(function () use ($order, $reason, $expectedVersion) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if (! $fresh->status->canCancel()) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }
            $previous = $fresh->status;

            $fresh->forceFill([
                'status' => PurchaseOrderStatus::Cancelled,
                'cancelled_at' => now(),
                'cancellation_reason' => $reason,
            ])->save();
            $this->bumpVersion($fresh);

            // Undo the informational incoming hint added at approval (§06).
            if (in_array($previous, [PurchaseOrderStatus::Approved, PurchaseOrderStatus::Ordered], true)) {
                $warehouse = Warehouse::query()->find($fresh->warehouse_id);
                if ($warehouse !== null) {
                    foreach ($fresh->items()->get() as $item) {
                        $this->engine->adjustIncoming(
                            ['type' => (string) $item->sellable_type, 'id' => (int) $item->sellable_id],
                            $warehouse,
                            '-'.ltrim($item->outstandingQty(), '-'),
                        );
                    }
                }
            }

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderCancelled,
            'purchase_order.updated',
            'purchase_order',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => PurchaseOrderStatus::Cancelled->value],
            changedFields: ['status'],
            auditMeta: ['po_number' => $result->po_number, 'reason' => $reason],
        );

        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $result->load('items')];
    }
}
