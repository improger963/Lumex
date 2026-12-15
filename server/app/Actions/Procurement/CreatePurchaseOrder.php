<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Actions\Procurement\Concerns\PurchaseOrderMath;
use App\Enums\AuditEvent;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\PurchaseOrder;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\DocumentNumbers;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Draft a purchase order (V4 §16).
 *
 * The PO number is sequence-derived (PO-YYYYMM-####), never client-supplied.
 * Unit prices are the drafter's explicit commercial data — when omitted the
 * action copies the recorded supplier-product price (verified data, not an
 * invention; absence of both is rejected). Totals are exact integer minor
 * units. A draft moves no stock and creates no financial record.
 */
final class CreatePurchaseOrder
{
    use PurchaseOrderMath;
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly SellableItems $sellables,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array{supplierId: int, warehouseId: int, orderDate?: ?string, expectedDate?: ?string, currency?: ?string, notes?: ?string, discountMinor?: int, taxMinor?: int, shippingMinor?: int, lines: list<array{sellableType: string, sellableId: int|string, qty: string|int|float, unitPrice?: ?string, discountMinor?: int, taxRate?: ?string, supplierProductId?: ?int}>}  $input
     * @return array{order: PurchaseOrder}
     */
    public function handle(User $actor, array $input): array
    {
        if (empty($input['lines'])) {
            throw new ApiException(422, 'PO_LINES_REQUIRED', __('procurement.errors.PO_LINES_REQUIRED'));
        }

        $order = DB::transaction(function () use ($actor, $input) {
            $supplier = Supplier::query()->active()->findOrFail((int) $input['supplierId']);
            $warehouse = Warehouse::query()->active()->findOrFail((int) $input['warehouseId']);
            $currency = (string) ($input['currency'] ?? $supplier->default_currency);

            $order = PurchaseOrder::query()->create([
                'po_number' => DocumentNumbers::next('PO', 'purchase_orders', 'po_number', 'Ym'),
                'supplier_id' => $supplier->id,
                'warehouse_id' => $warehouse->id,
                'status' => PurchaseOrderStatus::Draft,
                'order_date' => $input['orderDate'] ?? now()->toDateString(),
                'expected_date' => $input['expectedDate'] ?? null,
                'currency' => $currency,
                'notes' => $input['notes'] ?? null,
                'created_by' => $actor->id,
            ]);

            $computed = [];
            foreach ($input['lines'] as $line) {
                $sellable = $this->sellables->resolve((string) $line['sellableType'], (int) $line['sellableId']);
                $qty = Qty::of($line['qty']);

                if (! Qty::isPositive($qty)) {
                    throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
                }

                $supplierProduct = $this->matchingMapping($supplier->id, $sellable, $line);

                $unitPriceMinor = isset($line['unitPrice']) && $line['unitPrice'] !== null && $line['unitPrice'] !== ''
                    ? $this->toMinor($line['unitPrice'])
                    : $supplierProduct?->purchase_price_minor;

                if ($unitPriceMinor === null) {
                    // No explicit price and no recorded supplier price: refuse
                    // rather than invent a commercial figure (§16).
                    throw new ApiException(422, 'PO_LINE_PRICE_REQUIRED', __('procurement.errors.PO_LINE_PRICE_REQUIRED'));
                }

                $lineData = [
                    'qty' => $qty,
                    'unitPriceMinor' => $unitPriceMinor,
                    'discountMinor' => (int) ($line['discountMinor'] ?? 0),
                ];

                $order->items()->create([
                    'supplier_product_id' => $supplierProduct?->id,
                    'sellable_type' => $sellable['type'],
                    'sellable_id' => $sellable['id'],
                    'product_id' => $sellable['product']->id,
                    'variant_id' => $sellable['variant']?->id,
                    'qty_ordered' => $qty,
                    'unit_price_minor' => $unitPriceMinor,
                    'discount_minor' => $lineData['discountMinor'],
                    'tax_rate' => $line['taxRate'] ?? null,
                    'line_total_minor' => $this->lineTotalMinor($lineData),
                ]);

                $computed[] = $lineData;
            }

            $order->forceFill($this->documentTotals($computed, [
                'discountMinor' => $input['discountMinor'] ?? 0,
                'taxMinor' => $input['taxMinor'] ?? 0,
                'shippingMinor' => $input['shippingMinor'] ?? 0,
            ]))->save();

            return $order->load('items');
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderCreated,
            'purchase_order.updated',
            'purchase_order',
            (string) $order->id,
            $order->items->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all(),
            $actor,
            hint: ['status' => PurchaseOrderStatus::Draft->value],
            changedFields: ['status'],
            auditMeta: [
                'po_number' => $order->po_number,
                'supplier_id' => $order->supplier_id,
                'warehouse_id' => $order->warehouse_id,
                'lines' => $order->items->count(),
                // Totals are amounts: audit records only that the draft has value.
                'priced' => $order->total_minor > 0,
            ],
        );

        // PO lists/summaries changed (§25); no balance writes, so availability is untouched.
        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $order];
    }

    /**
     * @param  array{supplierProductId?: ?int, sellableType: string, sellableId: int|string}  $line
     * @param  array{type: string, id: int}  $sellable
     */
    private function matchingMapping(int $supplierId, array $sellable, array $line): ?SupplierProduct
    {
        if (isset($line['supplierProductId'])) {
            return SupplierProduct::query()
                ->where('id', (int) $line['supplierProductId'])
                ->where('supplier_id', $supplierId)
                ->firstOrFail();
        }

        return SupplierProduct::query()
            ->where('supplier_id', $supplierId)
            ->where('sellable_type', $sellable['type'])
            ->where('sellable_id', $sellable['id'])
            ->first();
    }
}
