<?php

namespace App\Services\Catalog;

use App\Models\AttributeDefinition;
use App\Models\Brand;
use App\Models\ProductAttributeValue;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Category-specific filter facets (V3 §17).
 *
 * Given the current filter context (category + search), returns the brands,
 * attribute definitions (with their available options), applicable measurement
 * ranges, price range and per-option result counts — computed with a handful of
 * aggregate queries rather than per-row N+1 (§17). Previously removed
 * delivery-related catalog filters are intentionally NOT restored.
 *
 * The response also carries the aggregates the storefront used to derive by
 * walking the whole catalog client-side (audit F32): per-category counts, the
 * in-stock product count and per-option counts with rendered spec keys.
 */
final class CatalogFilterService
{
    public function __construct(private readonly CatalogQueryService $query) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function facets(array $filters): array
    {
        // The facet pool mirrors the list narrowing exactly (CatalogQueryService):
        // union of the selected category subtrees plus any brand selection, so
        // facet counts never disagree with the grid the storefront renders.
        $categoryScoped = $this->poolCategories($filters);
        $brandIds = array_values(array_filter(array_map('intval', (array) ($filters['brandId'] ?? []))));

        $pool = fn (): Builder => DB::table('products')
            ->where('status', 'published')
            ->when($categoryScoped !== null, fn (Builder $q) => $q->whereIn('category_id', $categoryScoped))
            ->when($brandIds !== [], fn (Builder $q) => $q->whereIn('brand_id', $brandIds));

        $brandRows = $pool()
            ->whereNotNull('brand_id')
            ->groupBy('brand_id')
            ->select('brand_id', DB::raw('COUNT(*) as cnt'))
            ->pluck('cnt', 'brand_id');

        $brands = Brand::query()
            ->whereIn('id', array_map('intval', array_keys($brandRows->all())))
            ->orderBy('name')
            ->get()
            ->map(fn (Brand $b) => [
                'id' => (string) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'count' => (int) ($brandRows[$b->id] ?? 0),
            ])
            ->all();

        // Attribute definitions bound to the category subtree (or all when no category).
        $defs = $categoryScoped !== null
            ? AttributeDefinition::query()
                ->whereHas('categories', fn ($q) => $q->whereIn('categories.id', $categoryScoped))
                ->orderBy('sort_order')
                ->with('options.translations')
                ->get()
            : AttributeDefinition::query()->where('is_filterable', true)->orderBy('sort_order')->with('options.translations')->get();

        $priceRow = $pool()->selectRaw('MIN(base_price_minor) as min, MAX(base_price_minor) as max')->first();

        // Per-category result counts over the pool; the storefront rolls parents
        // up from these instead of walking the whole catalog (audit F32).
        $categoryCounts = $pool()
            ->whereNotNull('category_id')
            ->groupBy('category_id')
            ->select('category_id', DB::raw('COUNT(*) as cnt'))
            ->pluck('cnt', 'category_id');

        // Buyable-today verdict per §21: an active warehouse holding more on hand
        // than reserved. Same aggregation the availability rows use.
        $inStockCount = DB::table('inventory_balances')
            ->join('warehouses', 'warehouses.id', '=', 'inventory_balances.warehouse_id')
            ->where('warehouses.is_active', true)
            ->whereIn('inventory_balances.product_id', $pool()->select('id'))
            ->groupBy('inventory_balances.product_id')
            // Portable floor-at-zero (GREATEST is MySQL-only; SQLite has MAX(a,b)
            // but not as an aggregate guard — CASE works on both engines).
            ->havingRaw('SUM(CASE WHEN inventory_balances.on_hand_qty - inventory_balances.reserved_qty > 0 THEN inventory_balances.on_hand_qty - inventory_balances.reserved_qty ELSE 0 END) > 0')
            ->pluck('inventory_balances.product_id')
            ->count();

        $optionCounts = $this->optionCountsFor($defs, $pool());

        return [
            'brands' => $brands,
            'attributes' => $defs
                ->map(fn (AttributeDefinition $a) => [
                    'id' => (string) $a->id,
                    'code' => $a->code,
                    'type' => $a->type->value,
                    'unit' => $a->unit,
                    'label' => $a->localized('label'),
                    'options' => $a->options->map(fn ($o) => [
                        'id' => (string) $o->id,
                        'value' => $o->value,
                        'label' => $o->localized('label'),
                        'colorHex' => $o->color_hex,
                        // Rendered `attribute::option` label pair in hy — the exact
                        // key the spec sidebar sends back as `specKeys` (§17).
                        'specKey' => $a->translationValue('label', 'hy').'::'.$o->translationValue('label', 'hy'),
                        'count' => (int) ($optionCounts[(int) $a->id][(int) $o->id] ?? 0),
                    ])->all(),
                ])
                ->all(),
            'categoryCounts' => array_map('intval', $categoryCounts->all()),
            'inStockCount' => $inStockCount,
            'priceRange' => $priceRow ? [
                'min' => (float) (($priceRow->min ?? 0) / 100),
                'max' => (float) (($priceRow->max ?? 0) / 100),
                'currency' => config('lumex.currency', 'AMD'),
            ] : null,
            'totalProducts' => (int) $pool()->count(),
        ];
    }

    /**
     * Category pool for the facet narrowing: union of the selected subtrees, or
     * the legacy single-category scope; null means no category narrowing.
     *
     * @param  array<string, mixed>  $filters
     * @return list<int>|null
     */
    private function poolCategories(array $filters): ?array
    {
        if (! empty($filters['categoryIds']) && is_array($filters['categoryIds'])) {
            $ids = [];
            foreach ($filters['categoryIds'] as $rootId) {
                foreach ($this->query->categorySubtree((int) $rootId) as $id) {
                    $ids[$id] = true;
                }
            }

            return array_keys($ids);
        }

        return ! empty($filters['categoryId'])
            ? $this->query->categorySubtree((int) $filters['categoryId'])
            : null;
    }

    /**
     * Per-option result counts over the pool (§17 counts). One narrow read
     * covers both single-select rows (value_option_id) and multi-select rows
     * (value_multi), so every option-bearing facet gets a real count.
     *
     * @param  Collection<int, AttributeDefinition>  $defs
     * @return array<int, array<int, int>> attributeDefinitionId => optionId => count
     */
    private function optionCountsFor(Collection $defs, Builder $pool): array
    {
        $defIds = $defs->pluck('id')->all();
        if ($defIds === []) {
            return [];
        }

        $rows = ProductAttributeValue::query()
            ->whereIn('attribute_definition_id', $defIds)
            ->whereIn('product_id', $pool->select('id'))
            ->where(fn ($q) => $q->whereNotNull('value_option_id')->orWhereNotNull('value_multi'))
            ->get(['attribute_definition_id', 'value_option_id', 'value_multi']);

        $counts = [];
        foreach ($rows as $row) {
            $defId = (int) $row->attribute_definition_id;
            if ($row->value_option_id !== null) {
                $optionId = (int) $row->value_option_id;
                $counts[$defId][$optionId] = ($counts[$defId][$optionId] ?? 0) + 1;

                continue;
            }
            foreach ((array) ($row->value_multi ?? []) as $optionId) {
                $oid = (int) $optionId;
                $counts[$defId][$oid] = ($counts[$defId][$oid] ?? 0) + 1;
            }
        }

        return $counts;
    }
}
