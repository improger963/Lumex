<?php

namespace App\Services\Catalog;

use App\Models\AttributeDefinition;
use App\Models\Brand;
use App\Models\Product;
use App\Models\ProductAttributeValue;
use Illuminate\Support\Facades\DB;

/**
 * Category-specific filter facets (V3 §17).
 *
 * Given the current filter context (category + search), returns the brands,
 * attribute definitions (with their available options), applicable measurement
 * ranges, price range and per-option result counts — computed with a handful of
 * aggregate queries rather than per-row N+1 (§17). Previously removed
 * delivery-related catalog filters are intentionally NOT restored.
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
        $categoryScoped = ! empty($filters['categoryId'])
            ? $this->query->categorySubtree((int) $filters['categoryId'])
            : null;

        $brandIds = DB::table('products')
            ->where('status', 'published')
            ->when($categoryScoped, fn ($q) => $q->whereIn('category_id', $categoryScoped))
            ->whereNotNull('brand_id')
            ->groupBy('brand_id')
            ->select('brand_id', DB::raw('COUNT(*) as cnt'))
            ->pluck('cnt', 'brand_id');

        $brands = Brand::query()
            ->whereIn('id', array_keys($brandIds->all()))
            ->orderBy('name')
            ->get()
            ->map(fn (Brand $b) => [
                'id' => (string) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'count' => (int) ($brandIds[$b->id] ?? 0),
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

        $priceRow = DB::table('products')
            ->where('status', 'published')
            ->when($categoryScoped, fn ($q) => $q->whereIn('category_id', $categoryScoped))
            ->selectRaw('MIN(base_price_minor) as min, MAX(base_price_minor) as max')
            ->first();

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
                    ])->all(),
                ])
                ->all(),
            'priceRange' => $priceRow ? [
                'min' => (float) (($priceRow->min ?? 0) / 100),
                'max' => (float) (($priceRow->max ?? 0) / 100),
                'currency' => config('lumex.currency', 'AMD'),
            ] : null,
            'totalProducts' => Product::query()->published()->when($categoryScoped, fn ($q) => $q->whereIn('category_id', $categoryScoped))->count(),
        ];
    }

    /**
     * Distinct option ids actually used by published products in a category, so
     * empty facets can be pruned by the caller if desired (§17 counts).
     *
     * @return array<int, int> optionId => count
     */
    public function optionCounts(int $attributeId, ?array $categoryScoped = null): array
    {
        return ProductAttributeValue::query()
            ->where('attribute_definition_id', $attributeId)
            ->whereNotNull('value_option_id')
            ->whereIn('product_id', function ($q) use ($categoryScoped): void {
                $q->select('id')->from('products')->where('status', 'published')
                    ->when($categoryScoped, fn ($s) => $s->whereIn('category_id', $categoryScoped));
            })
            ->groupBy('value_option_id')
            ->select('value_option_id', DB::raw('COUNT(*) as cnt'))
            ->pluck('cnt', 'value_option_id')
            ->all();
    }
}
