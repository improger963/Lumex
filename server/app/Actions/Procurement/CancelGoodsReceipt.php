<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\GoodsReceiptStatus;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\GoodsReceipt;
use App\Models\InventoryMovement;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Cancel a posted goods receipt (V4 §17).
 *
 * History is never deleted: each accepted movement is compensated through
 * engine->reverse() under the deterministic key "receipt:{id}:cancel:{itemId}",
 * the PO line's received quantity rolls back, and the order status regresses
 * honestly (received → partially_received). Reversal can fail with
 * INSUFFICIENT_STOCK when the received units have already shipped onward —
 * the correct outcome: return the goods via a supplier return instead.
 */
final class CancelGoodsReceipt
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{receipt: GoodsReceipt} */
    public function handle(User $actor, GoodsReceipt $receipt, ?string $reason = null): array
    {
        $result = $this->engine->run(function () use ($actor, $receipt, $reason) {
            /** @var GoodsReceipt $fresh */
            $fresh = GoodsReceipt::query()->whereKey($receipt->id)->lockForUpdate()->firstOrFail();

            if ($fresh->status !== GoodsReceiptStatus::Posted) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            /** @var PurchaseOrder $order */
            $order = PurchaseOrder::query()->whereKey($fresh->purchase_order_id)->lockForUpdate()->firstOrFail();

            // Only receipts on a still-receivable history can be unwound; a
            // closed or cancelled PO document is frozen (§16 / §17).
            if (! in_array($order->status, [PurchaseOrderStatus::PartiallyReceived, PurchaseOrderStatus::Received], true)) {
                throw new ApiException(409, 'PO_LOCKED', __('procurement.errors.PO_LOCKED'));
            }

            $warehouse = Warehouse::query()->findOrFail($fresh->warehouse_id);

            foreach ($fresh->items()->get() as $line) {
                if (Qty::isZero((string) $line->qty_accepted)) {
                    continue;
                }

                $original = InventoryMovement::query()
                    ->where('idempotency_key', "receipt:{$fresh->id}:item:{$line->purchase_order_item_id}")
                    ->firstOrFail();

                $sellable = $this->sellables->resolve((string) $line->sellable_type, (int) $line->sellable_id);
                $this->engine->reverse($sellable, $original, $actor, $reason ?? __('procurement.receipts.cancelled'), "receipt:{$fresh->id}:cancel:{$line->purchase_order_item_id}");

                // Incoming hint goes back up: the goods are no longer accepted.
                $this->engine->adjustIncoming($sellable, $warehouse, (string) $line->qty_accepted);

                $item = $order->items()->whereKey($line->purchase_order_item_id)->firstOrFail();
                $item->forceFill(['qty_received' => Qty::sub((string) $item->qty_received, (string) $line->qty_accepted)])->save();
            }

            $fullyReceived = $order->items()->get()->every(fn ($item): bool => Qty::isZero($item->outstandingQty()));

            $order->forceFill([
                'status' => $fullyReceived ? PurchaseOrderStatus::Received : PurchaseOrderStatus::PartiallyReceived,
                'received_at' => null,
            ])->save();
            $this->bumpVersion($order);

            $fresh->forceFill([
                'status' => GoodsReceiptStatus::Cancelled,
                'cancelled_by' => $actor->id,
                'cancelled_at' => now(),
            ])->save();

            return ['receipt' => $fresh, 'order' => $order, 'productIds' => $order->items()
                ->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all()];
        });

        $this->emit(
            $this->request,
            AuditEvent::GoodsReceiptCancelled,
            'goods.receipt.cancelled',
            'goods_receipt',
            (string) $result['receipt']->id,
            $result['productIds'],
            $actor,
            hint: ['purchase_order_id' => (string) $result['receipt']->purchase_order_id],
            changedFields: ['onHand'],
            auditMeta: [
                'receipt_number' => $result['receipt']->receipt_number,
                'reason' => $reason,
            ],
        );

        $this->publishInventory($result['productIds'], $actor, hint: ['action' => 'receipt.cancel', 'receipt_id' => (string) $result['receipt']->id]);
        $this->publishAvailability($this->request, $result['productIds'], $actor, 'unknown');
        $this->invalidateInventory($this->cache, ['availability', 'lowstock', 'purchase', 'product', 'filters']);

        return ['receipt' => $result['receipt']->load('items')];
    }
}
