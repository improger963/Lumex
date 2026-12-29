<?php

namespace App\Services\Inventory;

use App\Models\InventoryBalance;
use App\Models\ProductVariant;
use App\Support\CatalogCache;
use Illuminate\Support\Collection;

/**
 * Public availability derivation (V4 §21). Turns inventory-engine balances into
 * the storefront-safe tri-state: available / out_of_stock / unknown, plus the one
 * number a storefront genuinely needs — how many units can actually be sold right
 * now. Nothing is fabricated: a product with no initialized stock rows is
 * explicitly "unknown" with a quantity of 0, never "in stock" and never "sold
 * out". Variant-led products aggregate to product level (any in-stock variant
 * makes the product available); balances count only the single logical stock
 * warehouse (Phase 02 — warehouse management was retired). Warehouse splits
 * and valuation never leave this service — `available_qty` is a single
 * sellable total (on-hand − reserved, floored at zero) that the storefront
 * needs to cap cart quantities and to feed the delivery estimate without
 * inventing a number.
 * Results are Redis-cached under the short `availability` family TTL; inventory
 * writes bump both this family and the `product` projection family after commit,
 * so a stale availability state can never outlive its movement. Balances remain
 * MySQL truth — this cache is a read model only (§25).
 */
final class AvailabilityService
{
    public const Available = 'available';

    public const OutOfStock = 'out_of_stock';

    public const Unknown = 'unknown';

    public function __construct(
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
    ) {}

    /**
     * Batch availability for published products.
     *
     * @param  list<int|string>  $productIds
     * @return array<string, array{status: string, variants: array<string, string>, variant_qty: array<string, int>, product_qty: int, product_status: string, available_qty: int}>
     */
    public function forProducts(array $productIds): array
    {
        $ids = array_values(array_unique(array_map(intval(...), $productIds)));
        if ($ids === []) {
            return [];
        }

        $ttl = (int) config('lumex.inventory.cache.availability_ttl', 120);
        $out = [];
        $missing = [];
        foreach ($ids as $id) {
            $cached = $this->cache->getEntity('availability', (string) $id);
            if (! is_array($cached) || ! isset($cached['status'])) {
                $missing[] = $id;
            } else {
                $out[(string) $id] = $cached;
            }
        }
        if ($missing === []) {
            return $out;
        }

        foreach ($this->compute($missing) as $pid => $row) {
            $this->cache->putEntity('availability', (string) $pid, $ttl, $row);
            $out[(string) $pid] = $row;
        }

        return $out;
    }

    /** Convenience for single-entity reads. @return array{status: string, variants: array<string, string>, variant_qty: array<string, int>, product_qty: int, product_status: string, available_qty: int} */
    public function forProduct(int $productId): array
    {
        return $this->forProducts([$productId])[(string) $productId]
            ?? ['status' => self::Unknown, 'variants' => [], 'variant_qty' => [], 'product_qty' => 0, 'product_status' => self::Unknown, 'available_qty' => 0];
    }

    /**
     * @param  list<int>  $productIds
     * @return array<int, array{status: string, variants: array<string, string>, variant_qty: array<string, int>, available_qty: int}>
     */
    private function compute(array $productIds): array
    {
        $variantOwner = ProductVariant::query()
            ->whereIn('product_id', $productIds)
            ->where('is_active', true)
            ->pluck('product_id')
            ->unique()
            ->flip(); // productIds that are variant-led (§04)

        $rows = InventoryBalance::query()
            ->whereIn('product_id', $productIds)
            ->where('warehouse_id', $this->engine->logicalWarehouse()->id)
            ->get(['product_id', 'variant_id', 'sellable_type', 'sellable_id', 'on_hand_qty', 'reserved_qty']);

        /** @var Collection<int, InventoryBalance> $byProduct */
        $byProduct = $rows->groupBy('product_id');

        $result = [];
        foreach ($productIds as $pid) {
            $group = $byProduct->get($pid, new Collection);
            if ($group->isEmpty()) {
                // §21: inventory not initialized for this product — say so.
                $result[$pid] = ['status' => self::Unknown, 'variants' => [], 'variant_qty' => [], 'product_qty' => 0, 'product_status' => self::Unknown, 'available_qty' => 0];

                continue;
            }

            $variants = [];
            $variantQty = [];
            $productQty = 0;
            $productStatus = self::Unknown;
            $availableQty = 0;
            foreach ($group as $balance) {
                $key = (string) ($balance->variant_id ?? $balance->sellable_id);
                $variants[$key] = $balance->isOutOfStock() ? self::OutOfStock : self::Available;
                // A negative balance is a data problem, not sellable stock: floor it.
                $qty = max(0, (int) $balance->availableQty());
                if ($balance->variant_id !== null) {
                    // Per-variant sellable quantity: the storefront must judge a
                    // selected variant by ITS OWN stock, never by the parent's
                    // aggregate or an unrelated variant's balance.
                    $variantQty[(string) $balance->variant_id] = ($variantQty[(string) $balance->variant_id] ?? 0) + $qty;
                } else {
                    $productQty += $qty;
                    $productStatus = $balance->isOutOfStock() ? self::OutOfStock : self::Available;
                }
                $availableQty += $qty;
            }

            // Variant-led products are available only through their variants;
            // stray product-level rows (defensively) do not flip the verdict.
            $isVariantLed = $variantOwner->offsetExists($pid);
            $statuses = array_values(array_filter(
                $variants,
                fn (string $status, string $key): bool => ! $isVariantLed || $key !== (string) $pid,
                ARRAY_FILTER_USE_BOTH,
            ));

            $result[$pid] = [
                'status' => in_array(self::Available, $statuses, true) ? self::Available : self::OutOfStock,
                'variants' => $isVariantLed ? $variants : [],
                'variant_qty' => $variantQty,
                'product_qty' => $productQty,
                'product_status' => $productStatus,
                'available_qty' => $availableQty,
            ];
        }

        return $result;
    }
}
