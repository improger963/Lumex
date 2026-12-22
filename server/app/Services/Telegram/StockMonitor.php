<?php

namespace App\Services\Telegram;

use App\Enums\TelegramEventType;
use App\Models\InventoryBalance;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Low-stock / out-of-stock transition alerts (Telegram Business Notification
 * Center §2).
 *
 * A scheduled sweep compares every inventory balance against the SAME state
 * the replenishment view uses (threshold = reorder_qty ?? min_stock_qty,
 * out-of-stock = available ≤ 0) and alerts ONLY on a transition — stock that
 * stays low across sweeps is not re-noticed, and a restock clears the marker.
 * That, plus the notifier's per-entity throttle window, is what keeps a
 * movement-heavy catalog from turning into a notification storm (§6).
 *
 * The state marker lives in cache: it is alerting bookkeeping, not a business
 * record, and losing it costs at most one duplicate alert (bounded by the
 * throttle window), never a wrong figure.
 */
final class StockMonitor
{
    /** State markers persist well beyond any sweep interval; they are hints. */
    private const MARKER_TTL_DAYS = 30;

    public function __construct(
        private readonly Notifier $notifier,
    ) {}

    /**
     * @return int number of alert notifications queued
     */
    public function sweep(): int
    {
        $queued = 0;

        $logicalId = (int) DB::table('warehouses')
            ->where('code', (string) config('lumex.inventory.logical_warehouse_code', 'LUMEX-STOCK'))
            ->value('id');

        $balances = InventoryBalance::query()
            ->with(['warehouse:id,name', 'product.translations', 'variant'])
            ->where('warehouse_id', $logicalId)
            ->get();

        foreach ($balances as $balance) {
            $state = $balance->isOutOfStock()
                ? 'out_of_stock'
                : ($balance->isLowStock() ? 'low_stock' : 'ok');

            $markerKey = "lumex:telegram:stock:{$balance->id}";
            $previous = (string) Cache::get($markerKey, 'ok');

            if ($state === 'ok') {
                Cache::forget($markerKey);

                continue;
            }

            Cache::put($markerKey, $state, now()->addDays(self::MARKER_TTL_DAYS));

            // Only a CHANGE of state is news: low → low across sweeps stays
            // quiet, low → out escalates once, out → low (a partial restock)
            // alerts once more.
            if ($previous === $state) {
                continue;
            }

            $type = $state === 'out_of_stock' ? TelegramEventType::OutOfStock : TelegramEventType::LowStock;

            $queued += $this->notifier->notify($type, [
                'productName' => $this->productName($balance),
                'sku' => (string) ($balance->variant?->sku ?? $balance->product?->sku ?? ''),
                'available' => number_format((float) $balance->availableQty(), 0, '.', ' '),
                'threshold' => ($balance->reorder_qty ?? $balance->min_stock_qty) !== null
                    ? (string) (int) ($balance->reorder_qty ?? $balance->min_stock_qty)
                    : '',
                'warehouse' => (string) ($balance->warehouse?->name ?? ''),
            ], [
                'entityType' => 'inventory_balance',
                'entityId' => (string) $balance->id,
            ]);
        }

        return $queued;
    }

    /**
     * Product display name: the Armenian translation, degrading to any
     * translation, then the variant suffix when only a variant is linked.
     */
    private function productName(InventoryBalance $balance): string
    {
        $translations = $balance->product?->translations;

        if ($translations !== null && $translations->isNotEmpty()) {
            $hy = $translations->firstWhere('locale', 'hy');

            return (string) ($hy?->name ?? $translations->first()?->name ?? '');
        }

        return '';
    }
}
