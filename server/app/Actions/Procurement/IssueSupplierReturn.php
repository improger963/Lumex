<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\GoodsReceiptStatus;
use App\Enums\MovementType;
use App\Enums\SupplierReturnStatus;
use App\Exceptions\ApiException;
use App\Models\GoodsReceipt;
use App\Models\GoodsReceiptItem;
use App\Models\GrniBalance;
use App\Models\Supplier;
use App\Models\SupplierReturn;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Finance\Integration\SupplierLedger;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\DocumentNumbers;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Issue an inventory-side supplier return (V4 §18).
 *
 * Returning goods posts one SupplierReturn movement per accepted receipt line,
 * capped by what was actually accepted minus what earlier returns already took
 * (§18 eligibility). Costs ride the original receipt snapshot; refunds, credit
 * notes and supplier payments are explicitly NOT produced here — the return
 * keeps the receipt reference future financial reconciliation will need.
 */
final class IssueSupplierReturn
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
     * @param  array{supplierId: int, warehouseId: int, goodsReceiptId?: ?int, reason?: ?string, notes?: ?string, idempotencyKey?: ?string, lines: list<array{goodsReceiptItemId: int, qty: string|int|float, reason?: ?string}>}  $input
     * @return array{supplierReturn: SupplierReturn, replayed: bool}
     */
    public function handle(User $actor, array $input): array
    {
        if (empty($input['lines'])) {
            throw new ApiException(422, 'RETURN_LINES_REQUIRED', __('procurement.errors.RETURN_LINES_REQUIRED'));
        }

        if (($key = $input['idempotencyKey'] ?? null) !== null) {
            $existing = SupplierReturn::query()->where('idempotency_key', $key)->first();
            if ($existing !== null) {
                return ['supplierReturn' => $existing->load('items'), 'replayed' => true];
            }
        }

        $result = $this->engine->run(function () use ($actor, $input) {
            $supplier = Supplier::query()->findOrFail((int) $input['supplierId']);
            $warehouse = Warehouse::query()->active()->findOrFail((int) $input['warehouseId']);

            $receipt = isset($input['goodsReceiptId']) && $input['goodsReceiptId'] !== null
                ? GoodsReceipt::query()->where('status', GoodsReceiptStatus::Posted)->findOrFail((int) $input['goodsReceiptId'])
                : null;

            $return = SupplierReturn::query()->create([
                'return_number' => DocumentNumbers::next('SR', 'supplier_returns', 'return_number'),
                'supplier_id' => $supplier->id,
                'warehouse_id' => $warehouse->id,
                'goods_receipt_id' => $receipt?->id,
                'status' => SupplierReturnStatus::Issued,
                'reason' => $input['reason'] ?? null,
                'notes' => $input['notes'] ?? null,
                'issued_by' => $actor->id,
                'issued_at' => now(),
                'idempotency_key' => $input['idempotencyKey'] ?? null,
            ]);

            $specs = [];
            foreach ($input['lines'] as $line) {
                $receiptItem = GoodsReceiptItem::query()->findOrFail((int) $line['goodsReceiptItemId']);

                if ($receiptItem->qty_accepted === null || Qty::isZero((string) $receiptItem->qty_accepted)) {
                    throw new ApiException(422, 'RETURN_NOT_ELIGIBLE', __('procurement.errors.RETURN_NOT_ELIGIBLE'));
                }

                $qty = Qty::of($line['qty']);
                if (! Qty::isPositive($qty)) {
                    throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
                }

                // Eligibility cap: accepted − already returned (live returns only) (§18).
                $alreadyReturned = (string) DB::table('supplier_return_items as sri')
                    ->join('supplier_returns as sr', 'sr.id', '=', 'sri.supplier_return_id')
                    ->where('sri.goods_receipt_item_id', $receiptItem->id)
                    ->where('sr.status', SupplierReturnStatus::Issued->value)
                    ->sum('sri.quantity');
                $eligible = Qty::sub((string) $receiptItem->qty_accepted, $alreadyReturned);

                if (Qty::gt($qty, $eligible)) {
                    throw new ApiException(422, 'RETURN_OVER_ELIGIBLE', __('procurement.errors.RETURN_OVER_ELIGIBLE'));
                }

                $sellable = $this->sellables->resolve((string) $receiptItem->sellable_type, (int) $receiptItem->sellable_id);

                $return->items()->create([
                    'supplier_return_id' => $return->id,
                    'goods_receipt_item_id' => $receiptItem->id,
                    'sellable_type' => $sellable['type'],
                    'sellable_id' => $sellable['id'],
                    'quantity' => $qty,
                    'reason' => $line['reason'] ?? $input['reason'] ?? null,
                ]);

                $specs[] = ['sellable' => $sellable, 'qty' => $qty, 'item' => $receiptItem];
            }

            // Deterministic lock order, then issue movements out of the warehouse (§09 / §18).
            $this->engine->prewarm(array_map(
                fn (array $s): array => [
                    'type' => $s['sellable']['type'],
                    'id' => $s['sellable']['id'],
                    'warehouse_id' => (int) $warehouse->id,
                ],
                $specs,
            ));

            $return->load('items');
            $totalCostMinor = 0; // V8.2.3 §16 — cumulative return cost for posting.
            foreach ($specs as $index => $s) {
                $returnItem = $return->items[$index];

                $this->engine->apply($s['sellable'], $warehouse, MovementType::SupplierReturn, Qty::negate($s['qty']), [
                    'reference_type' => 'supplier_return_item',
                    'reference_id' => $returnItem->id,
                    'reference_number' => $return->return_number,
                    'reason' => $s['item']->rejection_reason !== null ? 'rejected_goods' : 'supplier_return',
                    'unit_cost_minor' => $s['item']->unit_cost_minor !== null ? (int) $s['item']->unit_cost_minor : null,
                    'idempotency_key' => "supplier_return:{$return->id}:line:{$returnItem->id}",
                    'actor' => $actor,
                ]);

                // Accumulate cost from original receipt snapshot.
                if ($s['item']->unit_cost_minor !== null && (int) $s['item']->unit_cost_minor > 0) {
                    $totalCostMinor += (int) round((float) $s['qty'] * (int) $s['item']->unit_cost_minor);
                }
            }

            // V8.2.3 §16 — enqueue return financial posting inside the return transaction.
            if ($totalCostMinor > 0) {
                $isInvoiced = $receipt !== null
                    && GrniBalance::query()
                        ->where('goods_receipt_id', $receipt->id)
                        ->where('invoiced_minor', '>', 0)
                        ->exists();
                $this->finance->onReturnIssued($return, $totalCostMinor, $isInvoiced, $actor);
            }

            return ['supplierReturn' => $return, 'productIds' => array_values(array_unique(array_map(
                fn (array $s): string => (string) $s['sellable']['product']->id,
                $specs,
            )))];
        });

        $return = $result['supplierReturn'];
        $productIds = $result['productIds'];

        $this->emit(
            $this->request,
            AuditEvent::SupplierReturnIssued,
            'supplier_return.updated',
            'supplier_return',
            (string) $return->id,
            $productIds,
            $actor,
            hint: ['status' => SupplierReturnStatus::Issued->value],
            changedFields: ['onHand'],
            auditMeta: [
                'return_number' => $return->return_number,
                'supplier_id' => $return->supplier_id,
                'warehouse_id' => $return->warehouse_id,
                'goods_receipt_id' => $return->goods_receipt_id,
                'lines' => $return->items->count(),
            ],
        );

        $this->publishInventory($productIds, $actor, hint: ['action' => 'return.issue', 'supplier_return_id' => (string) $return->id]);
        $this->publishAvailability($this->request, $productIds, $actor, 'unknown');
        $this->invalidateInventory($this->cache, ['availability', 'lowstock', 'purchase']);

        return ['supplierReturn' => $return, 'replayed' => false];
    }
}
