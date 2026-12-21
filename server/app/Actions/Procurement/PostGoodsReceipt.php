<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\GoodsReceiptStatus;
use App\Enums\MovementType;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\GoodsReceipt;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderItem;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Finance\Integration\SupplierLedger;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\DocumentNumbers;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Post a goods receipt against a purchase order (V4 §17).
 *
 * Partial and multiple receipts per PO are first-class. Only ACCEPTED units
 * move stock — rejected quantities are recorded with a reason and stay off the
 * balance. Unit costs copy the frozen PO snapshot, never current supplier
 * prices (§17 / §19). Over-receipt beyond the approved outstanding quantity is
 * refused, and a client idempotency key makes a double-submitted receipt
 * replay the original document instead of posting twice.
 */
final class PostGoodsReceipt
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
        private readonly SupplierLedger $finance,
    ) {}

    /**
     * @param  array{lines: list<array{poItemId: int, qtyReceived: string|int|float, qtyAccepted?: string|int|float|null, rejectionReason?: ?string}>, supplierDeliveryRef?: ?string, notes?: ?string, receivedAt?: ?string, idempotencyKey?: ?string, version?: ?int}  $input
     * @return array{receipt: GoodsReceipt, replayed: bool}
     */
    public function handle(User $actor, PurchaseOrder $order, array $input): array
    {
        if (empty($input['lines'])) {
            throw new ApiException(422, 'RECEIPT_LINES_REQUIRED', __('inventory.errors.RECEIPT_LINES_REQUIRED'));
        }

        if (($key = $input['idempotencyKey'] ?? null) !== null) {
            $existing = GoodsReceipt::query()->where('idempotency_key', $key)->first();
            if ($existing !== null) {
                return ['receipt' => $existing->load('items'), 'replayed' => true];
            }
        }

        $result = $this->engine->run(function () use ($actor, $order, $input) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $input['version'] ?? null);

            if (! $fresh->status->isReceivable()) {
                throw new ApiException(409, 'PO_NOT_RECEIVABLE', __('procurement.errors.PO_NOT_RECEIVABLE'));
            }

            $warehouse = Warehouse::query()->active()->findOrFail($fresh->warehouse_id);
            $items = $fresh->items()->lockForUpdate()->get()->keyBy('id');

            $plan = [];
            foreach ($input['lines'] as $line) {
                $item = $items->get((int) $line['poItemId'])
                    ?? throw new ApiException(422, 'PO_LINE_NOT_FOUND', __('procurement.errors.PO_LINE_NOT_FOUND'));

                $received = Qty::of($line['qtyReceived']);
                $accepted = isset($line['qtyAccepted']) && $line['qtyAccepted'] !== '' && $line['qtyAccepted'] !== null
                    ? Qty::of($line['qtyAccepted'])
                    : $received;
                $rejected = Qty::sub($received, $accepted);

                if (! Qty::isPositive($received)) {
                    throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
                }
                if (Qty::isNegative($rejected) || Qty::isNegative($accepted)) {
                    throw new ApiException(422, 'RECEIPT_QTY_INVALID', __('procurement.errors.RECEIPT_QTY_INVALID'));
                }
                // Prevent over-receipt against the approved snapshot (§17).
                if (Qty::gt($accepted, $item->outstandingQty())) {
                    throw new ApiException(422, 'OVER_RECEIPT', __('procurement.errors.OVER_RECEIPT'));
                }

                $plan[] = [
                    'item' => $item,
                    'received' => $received,
                    'accepted' => $accepted,
                    'rejected' => $rejected,
                    'reason' => $line['rejectionReason'] ?? null,
                ];
            }

            $receipt = GoodsReceipt::query()->create([
                'receipt_number' => DocumentNumbers::next('GR', 'goods_receipts', 'receipt_number'),
                'purchase_order_id' => $fresh->id,
                'warehouse_id' => $warehouse->id,
                'status' => GoodsReceiptStatus::Posted,
                'supplier_delivery_ref' => $input['supplierDeliveryRef'] ?? null,
                'received_at' => $input['receivedAt'] ?? now()->toIso8601String(),
                'received_by' => $actor->id,
                'notes' => $input['notes'] ?? null,
                'idempotency_key' => $input['idempotencyKey'] ?? null,
            ]);

            // Deterministic multi-row lock order before movements (§09).
            $this->engine->prewarm(array_map(
                fn (array $p): array => [
                    'type' => (string) $p['item']->sellable_type,
                    'id' => (int) $p['item']->sellable_id,
                    'warehouse_id' => (int) $warehouse->id,
                ],
                $plan,
            ));

            $acceptedCostMinor = 0; // V8.2.3 §05 — cumulative accepted acquisition cost.

            foreach ($plan as $p) {
                /** @var PurchaseOrderItem $item */
                $item = $p['item'];
                $sellable = $this->sellables->resolve((string) $item->sellable_type, (int) $item->sellable_id);

                $receipt->items()->create([
                    'goods_receipt_id' => $receipt->id,
                    'purchase_order_item_id' => $item->id,
                    'sellable_type' => $sellable['type'],
                    'sellable_id' => $sellable['id'],
                    'qty_received' => $p['received'],
                    'qty_accepted' => $p['accepted'],
                    'qty_rejected' => $p['rejected'],
                    'unit_cost_minor' => $item->unit_price_minor,
                    'rejection_reason' => ! Qty::isZero($p['rejected'])
                        ? ($p['reason'] ?? __('procurement.receipts.rejected_default'))
                        : $p['reason'],
                ]);

                if (Qty::isPositive($p['accepted'])) {
                    $this->engine->apply($sellable, $warehouse, MovementType::GoodsReceipt, $p['accepted'], [
                        'reference_type' => 'receipt',
                        'reference_id' => $receipt->id,
                        'reference_number' => $receipt->receipt_number,
                        'unit_cost_minor' => (int) $item->unit_price_minor,
                        'currency' => $fresh->currency,
                        'idempotency_key' => "receipt:{$receipt->id}:item:{$item->id}",
                        'actor' => $actor,
                    ]);

                    // V8.2.3 §05 — accumulate accepted cost for GRNI posting.
                    $acceptedCostMinor += (int) round((float) $p['accepted'] * (int) $item->unit_price_minor);

                    // Accepted goods settle the informational incoming hint (§06).
                    $this->engine->adjustIncoming($sellable, $warehouse, Qty::negate($p['accepted']));

                    $item->forceFill(['qty_received' => Qty::add((string) $item->qty_received, $p['accepted'])])->save();
                }
            }

            $outstanding = $fresh->items()->get()
                ->reduce(fn (string $carry, $item): string => Qty::add($carry, $item->outstandingQty()), '0');

            $fullyReceived = Qty::isZero($outstanding);
            $fresh->forceFill([
                'status' => $fullyReceived ? PurchaseOrderStatus::Received : PurchaseOrderStatus::PartiallyReceived,
                'received_at' => $fullyReceived ? now() : $fresh->received_at,
            ])->save();
            $this->bumpVersion($fresh);

            // V8.2.3 §05 — enqueue GRNI posting inside the receipt transaction.
            $this->finance->onGoodsReceiptPosted($receipt, $acceptedCostMinor, $actor);

            return [
                'receipt' => $receipt->load('items'),
                'order' => $fresh,
                'fullyReceived' => $fullyReceived,
                'productIds' => array_values(array_unique(array_map(
                    fn (array $p): string => (string) $p['item']->product_id,
                    $plan,
                ))),
            ];
        });

        $receipt = $result['receipt'];
        $productIds = $result['productIds'];

        $this->emit(
            $this->request,
            AuditEvent::GoodsReceived,
            'goods.received',
            'goods_receipt',
            (string) $receipt->id,
            $productIds,
            $actor,
            hint: ['purchase_order_id' => (string) $receipt->purchase_order_id],
            changedFields: ['onHand'],
            auditMeta: [
                'receipt_number' => $receipt->receipt_number,
                'po_number' => $result['order']->po_number,
                'fully_received' => $result['fullyReceived'],
                'lines' => $receipt->items->count(),
            ],
        );

        $this->publishInventory($productIds, $actor, hint: ['action' => 'receipt.post', 'receipt_id' => (string) $receipt->id]);
        $this->publishAvailability($this->request, $productIds, $actor, 'unknown');
        $this->invalidateInventory($this->cache, ['availability', 'lowstock', 'purchase', 'product', 'filters']);

        return ['receipt' => $receipt, 'replayed' => false];
    }
}
