<?php

namespace App\Services\Procurement;

use App\Enums\MovementType;
use App\Enums\ProductStatus;
use App\Enums\PurchaseOrderStatus;
use App\Models\InventoryBalance;
use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\SupplierProduct;
use App\Support\Qty;

/**
 * Threshold-driven replenishment planning (V4 §20).
 *
 * Suggestions derive ONLY from recorded facts: configured thresholds on the
 * balance rows, actual ledger history inside the lookback window, and open
 * purchase orders. There are no sales forecasts and no automatic POs — the
 * planner proposes a quantity and the human buyer decides (§20).
 *
 * Quantities are surfaced as display floats derived from the exact decimal
 * strings; every input to the math stays bcmath-exact. Rows without a
 * threshold are omitted rather than assigned an invented default.
 */
final class ReplenishmentService
{
    /**
     * @param  array{lookbackDays?: int, coverDays?: int, safetyUnits?: int}  $assumptions
     * @return list<array<string, mixed>>
     */
    public function plan(array $assumptions = []): array
    {
        $inputs = [
            'lookbackDays' => min(365, max(1, (int) ($assumptions['lookbackDays'] ?? 30))),
            'coverDays' => min(365, max(0, (int) ($assumptions['coverDays'] ?? 14))),
            'safetyUnits' => max(0, (int) ($assumptions['safetyUnits'] ?? 0)),
        ];
        $since = now()->subDays($inputs['lookbackDays']);

        $products = Product::query()
            ->where('status', '!=', ProductStatus::Archived)
            ->with('translations:id,product_id,locale,name')
            ->orderBy('id')
            ->get(['id', 'sku']);

        $balances = InventoryBalance::query()
            ->whereIn('product_id', $products->pluck('id'))
            ->get(['product_id', 'on_hand_qty', 'reserved_qty', 'reorder_qty', 'min_stock_qty'])
            ->groupBy('product_id');

        $soldByProduct = [];
        $movementRows = InventoryMovement::query()
            ->whereIn('type', [MovementType::StockIssue, MovementType::ReservationConsumed])
            ->where('created_at', '>=', $since)
            ->get(['product_id', 'quantity']);
        foreach ($movementRows as $movement) {
            $soldByProduct[$movement->product_id] = Qty::add(
                $soldByProduct[$movement->product_id] ?? '0',
                Qty::abs((string) $movement->quantity),
            );
        }

        $incomingByProduct = [];
        $purchasesByProduct = [];
        $openOrders = PurchaseOrder::query()
            ->whereIn('status', [
                PurchaseOrderStatus::Approved,
                PurchaseOrderStatus::Ordered,
                PurchaseOrderStatus::PartiallyReceived,
            ])
            ->with(['items:id,purchase_order_id,product_id,qty_ordered,qty_received', 'supplier:id,name'])
            ->get();
        foreach ($openOrders as $order) {
            foreach ($order->items as $item) {
                $outstanding = $item->outstandingQty();
                if (! Qty::isPositive($outstanding)) {
                    continue;
                }
                $incomingByProduct[$item->product_id] = Qty::add(
                    $incomingByProduct[$item->product_id] ?? '0',
                    $outstanding,
                );
                $purchasesByProduct[$item->product_id][] = [
                    'id' => (int) $order->id,
                    'supplierName' => (string) $order->supplier?->name,
                ];
            }
        }

        // Verified supplier facts only: never an invented lead time or MOQ.
        $mappings = SupplierProduct::query()
            ->where('is_active', true)
            ->whereIn('product_id', $products->pluck('id'))
            ->orderByDesc('is_preferred')
            ->get(['product_id', 'min_order_qty', 'lead_time_days', 'is_preferred'])
            ->groupBy('product_id');

        $rows = [];
        foreach ($products as $product) {
            $productBalances = $balances->get($product->id);
            if ($productBalances === null || $productBalances->isEmpty()) {
                continue; // Uninitialized inventory: never fabricated as zero-everywhere (§20).
            }

            $available = '0';
            $threshold = null;
            foreach ($productBalances as $balance) {
                $available = Qty::add($available, $balance->availableQty());
                $rowThreshold = $balance->reorder_qty ?? $balance->min_stock_qty;
                if ($rowThreshold !== null) {
                    $threshold = Qty::add((string) ($threshold ?? '0'), (string) $rowThreshold);
                }
            }

            if ($threshold === null || Qty::gt($available, $threshold)) {
                continue; // Above threshold or unconfigured — nothing to replenish.
            }

            $sold = $soldByProduct[$product->id] ?? '0';
            $incoming = $incomingByProduct[$product->id] ?? '0';
            $productMappings = $mappings->get($product->id) ?? collect();
            $leadDays = $productMappings->pluck('lead_time_days')->filter()->min();
            $moq = $productMappings->firstWhere('is_preferred', true)?->min_order_qty
                ?? $productMappings->first()?->min_order_qty;

            // Demand term is recorded history over the window, not a forecast.
            $demandTerm = Qty::isPositive($sold)
                ? Qty::ceil(Qty::div(Qty::mul($sold, (string) $inputs['coverDays']), (string) $inputs['lookbackDays'], 4))
                : '0';
            $target = Qty::ceil(Qty::add(Qty::add($threshold, $demandTerm, 3), (string) $inputs['safetyUnits']));
            $suggested = Qty::sub(Qty::sub($target, $available, 3), $incoming, 3);
            if (Qty::isNegative($suggested)) {
                $suggested = '0';
            }
            if ($moq !== null && Qty::isPositive($suggested) && Qty::lt($suggested, (string) $moq)) {
                $suggested = (string) $moq; // Respect a recorded minimum order quantity.
            }

            $rows[] = [
                'product_id' => (int) $product->id,
                'name' => $product->translationValue('name') ?? '',
                'sku' => (string) $product->sku,
                'purchases' => $purchasesByProduct[$product->id] ?? [],
                'available' => (float) $available,
                'incoming' => (float) $incoming,
                'sold' => (float) $sold,
                'lead_days' => $leadDays !== null ? (int) $leadDays : null,
                'min_order_qty' => $moq !== null ? (float) $moq : null,
                'threshold' => (float) $threshold,
                'suggested' => (float) $suggested,
                'out_of_stock' => Qty::lte($available, '0'),
                'insufficient_history' => Qty::isZero($sold),
                'assumptions' => $inputs,
            ];
        }

        usort($rows, fn (array $a, array $b): int => [$b['out_of_stock'], $b['suggested']] <=> [$a['out_of_stock'], $a['suggested']]);

        return $rows;
    }

    /**
     * Low-stock / out-of-stock monitor rows (V4 §20). A balance qualifies only
     * with a configured threshold (reorder_qty preferred); items without one
     * are unconfigured, never silently "low". Out-of-stock rows surface even
     * without a threshold — zero available is a fact, not an assumption.
     *
     * @return list<array<string, mixed>>
     */
    public function lowStock(): array
    {
        $balances = InventoryBalance::query()
            ->with(['warehouse:id,name', 'product:id,sku', 'variant:id,sku'])
            ->get();

        $rows = [];
        foreach ($balances as $balance) {
            $threshold = $balance->reorder_qty ?? $balance->min_stock_qty;
            $available = $balance->availableQty();

            if (! $balance->isOutOfStock() && ! $balance->isLowStock()) {
                continue;
            }

            $rows[] = [
                'sellable_type' => (string) $balance->sellable_type,
                'sellable_id' => (int) $balance->sellable_id,
                'product_id' => (int) $balance->product_id,
                'variant_id' => $balance->variant_id !== null ? (int) $balance->variant_id : null,
                'warehouse_id' => (int) $balance->warehouse_id,
                'warehouse_name' => (string) ($balance->warehouse?->name ?? ''),
                'sku' => (string) ($balance->variant?->sku ?? $balance->product?->sku ?? ''),
                'on_hand' => (float) $balance->on_hand_qty,
                'reserved' => (float) $balance->reserved_qty,
                'available' => (float) $available,
                'threshold' => $threshold !== null ? (float) $threshold : null,
                'state' => Qty::lte($available, '0') ? 'out_of_stock' : 'low_stock',
            ];
        }

        usort($rows, fn (array $a, array $b): int => $a['available'] <=> $b['available']);

        return $rows;
    }
}
