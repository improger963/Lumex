<?php

namespace App\Services\Catalog;

use App\Domain\Money;
use App\Enums\AttributeType;
use App\Http\Resources\ProductResource;
use App\Models\AttributeDefinition;
use App\Models\Brand;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Services\Inventory\AvailabilityService;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\UnitPrice;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Pagination\LengthAwarePaginator as LengthAwarePaginatorImplementation;
use Illuminate\Support\Collection;

/**
 * Storefront listing projection where every active variant is a catalog item.
 *
 * Parent records remain the storage and administration unit. This service only
 * expands them into sellables before filtering, sorting and pagination; pricing
 * and availability always come from their existing authoritative services.
 */
final class ExpandedCatalogService
{
    public function __construct(
        private readonly CatalogQueryService $query,
        private readonly AvailabilityService $availability,
        private readonly PricingEngine $pricing,
    ) {}

    /** @param array<string, mixed> $filters */
    public function paginate(array $filters, PricingContext $context, int $perPage, int $page): LengthAwarePaginator
    {
        $items = $this->entries($filters, $context)
            ->filter(fn (array $entry): bool => $this->matches($entry, $filters))
            ->sort($this->sorter($filters))
            ->values();

        return new LengthAwarePaginatorImplementation(
            $items->forPage($page, $perPage)->values(),
            $items->count(),
            $perPage,
            $page,
            ['path' => url('/api/v1/catalog/products'), 'pageName' => 'page'],
        );
    }

    /** @param array<string, mixed> $filters */
    public function facets(array $filters, PricingContext $context): array
    {
        $entries = $this->entries($filters, $context, true);
        $categoryIds = $this->categoryScope($filters);
        $definitions = $categoryIds !== null
            ? AttributeDefinition::query()
                ->whereHas('categories', fn ($q) => $q->whereIn('categories.id', $categoryIds))
                ->orderBy('sort_order')
                ->with('options.translations')
                ->get()
            : AttributeDefinition::query()->where('is_filterable', true)
                ->orderBy('sort_order')->with('options.translations')->get();

        $brandCounts = $entries->groupBy(fn (array $entry): string => (string) $entry['product']->brand_id)
            ->map->count();
        $brands = Brand::query()
            ->whereIn('id', $brandCounts->keys()->filter()->all())
            ->orderBy('name')->get()
            ->map(fn (Brand $brand): array => [
                'id' => (string) $brand->id,
                'name' => $brand->name,
                'slug' => $brand->slug,
                'count' => (int) $brandCounts[(string) $brand->id],
            ])->all();

        $categoryCounts = [];
        $optionCounts = [];
        foreach ($entries as $entry) {
            $categoryId = (string) $entry['product']->category_id;
            $categoryCounts[$categoryId] = ($categoryCounts[$categoryId] ?? 0) + 1;
            foreach ($entry['attributes'] as $code => $value) {
                $definition = $definitions->firstWhere('code', $code);
                if ($definition === null) {
                    continue;
                }
                $values = is_array($value) ? $value : [$value];
                foreach ($values as $optionValue) {
                    if ($optionValue === null || $optionValue === '') {
                        continue;
                    }
                    $option = $definition->options->firstWhere('value', (string) $optionValue);
                    if ($option !== null) {
                        $optionCounts[(int) $definition->id][(int) $option->id]
                            = ($optionCounts[(int) $definition->id][(int) $option->id] ?? 0) + 1;
                    }
                }
            }
        }

        $prices = $entries->pluck('priceMinor')->filter(fn (int $price): bool => $price > 0);
        $attributeFacets = $definitions->map(fn (AttributeDefinition $definition): array => [
            'id' => (string) $definition->id,
            'code' => $definition->code,
            'type' => $definition->type->value,
            'unit' => $definition->unit,
            'label' => $definition->localized('label'),
            'options' => $definition->options->map(fn ($option): array => [
                'id' => (string) $option->id,
                'value' => $option->value,
                'label' => $option->localized('label'),
                'colorHex' => $option->color_hex,
                'specKey' => $definition->translationValue('label', 'hy').'::'.$option->translationValue('label', 'hy'),
                'count' => (int) ($optionCounts[(int) $definition->id][(int) $option->id] ?? 0),
            ])->all(),
        ])->all();

        return [
            'brands' => $brands,
            'attributes' => array_merge($attributeFacets, $this->legacyFacets($entries, $definitions)),
            'categoryCounts' => array_map('intval', $categoryCounts),
            'inStockCount' => $entries->where('status', AvailabilityService::Available)->count(),
            'priceRange' => $prices->isEmpty() ? null : [
                'min' => (float) Money::fromMinorUnits($prices->min())->toString(),
                'max' => (float) Money::fromMinorUnits($prices->max())->toString(),
                'currency' => config('lumex.currency', 'AMD'),
            ],
            'totalProducts' => $entries->count(),
        ];
    }

    /**
     * Resolve exact product:/variant: identities for wishlist and comparison.
     * Missing, inactive or unpublished sellables are omitted, never substituted.
     *
     * @param list<string> $tokens
     * @return list<array<string, mixed>>
     */
    public function sellables(array $tokens, PricingContext $context): array
    {
        $tokens = array_values(array_unique($tokens));
        $productIds = [];
        $variantIds = [];
        foreach ($tokens as $token) {
            [$type, $id] = explode(':', $token, 2);
            if ($type === 'product') {
                $productIds[] = (int) $id;
            } else {
                $variantIds[] = (int) $id;
            }
        }

        $owners = $variantIds === [] ? collect() : ProductVariant::query()
            ->whereIn('id', $variantIds)->where('is_active', true)->pluck('product_id');
        $products = $this->candidates([])
            ->where(fn ($q) => $q->whereIn('id', $productIds)->orWhereIn('id', $owners))
            ->get();
        $entries = $this->expand($products, $context)->keyBy('key');
        $items = [];
        foreach ($tokens as $token) {
            if (isset($entries[$token])) {
                $items[] = $entries[$token];
            }
        }

        return $items;
    }

    /**
     * Load scoped parents once, then expand with one availability and one pricing
     * batch. Sellable-level predicates are intentionally applied after expansion.
     *
     * @param array<string, mixed> $filters
     * @return Collection<int, array<string, mixed>>
     */
    private function entries(array $filters, PricingContext $context, bool $scopeOnly = false): Collection
    {
        $scope = $scopeOnly
            ? array_intersect_key($filters, array_flip(['categoryIds', 'categoryId', 'brandId', 'featured']))
            : $filters;
        $products = $this->candidates($scope)->get();

        return $this->expand($products, $context);
    }

    /** @param array<string, mixed> $filters */
    private function candidates(array $filters): \Illuminate\Database\Eloquent\Builder
    {
        $query = Product::query()->published();
        $categoryIds = $this->categoryScope($filters);
        if ($categoryIds !== null) {
            $query->whereIn('category_id', $categoryIds);
        }
        $brandIds = array_values(array_filter(array_map('intval', (array) ($filters['brandId'] ?? []))));
        if ($brandIds !== []) {
            $query->whereIn('brand_id', $brandIds);
        }
        if (isset($filters['featured']) && $filters['featured'] !== null && $filters['featured'] !== '') {
            $query->where('is_featured', filter_var($filters['featured'], FILTER_VALIDATE_BOOLEAN));
        }

        return $query->with([
            'category:id,slug', 'category.translations', 'brand:id,slug,name',
            'translations', 'images', 'variants' => fn ($q) => $q->where('is_active', true),
            'attributeValues.attribute.translations', 'attributeValues.option.translations',
        ])->withReviewStats();
    }

    /** @return list<int>|null */
    private function categoryScope(array $filters): ?array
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
     * @param Collection<int, Product> $products
     * @return Collection<string, array<string, mixed>>
     */
    private function expand(Collection $products, PricingContext $context): Collection
    {
        if ($products->isEmpty()) {
            return collect();
        }

        $availability = $this->availability->forProducts($products->pluck('id')->all());
        $lines = [];
        foreach ($products as $product) {
            $lines[] = ['type' => 'product', 'id' => (int) $product->id];
            foreach ($product->variants as $variant) {
                $lines[] = ['type' => 'variant', 'id' => (int) $variant->id];
            }
        }
        $prices = $this->pricing->priceCatalog($lines, $context);
        $entries = collect();

        foreach ($products as $product) {
            $resource = ProductResource::make($product);
            $stock = $availability[(string) $product->id] ?? [
                'status' => AvailabilityService::Unknown,
                'variants' => [], 'variant_qty' => [], 'product_qty' => 0,
                'product_status' => AvailabilityService::Unknown, 'available_qty' => 0,
            ];
            $sellables = [null, ...$product->variants->all()];
            foreach ($sellables as $variant) {
                $type = $variant === null ? 'product' : 'variant';
                $id = (int) ($variant?->id ?? $product->id);
                $key = $type.':'.$id;
                $unit = $prices[$key] ?? null;
                if (! $unit instanceof UnitPrice) {
                    continue;
                }

                $payload = ProductResource::make($product, false, $variant)->resolve(request());
                $payload = $this->withCommercialProjection($payload, $unit, $stock, $variant);
                $entries->put($key, [
                    'key' => $key,
                    'product' => $product,
                    'variant' => $variant,
                    'payload' => $payload,
                    'attributes' => $payload['attributes'],
                    'specs' => $payload['specs'],
                    'label' => $variant === null ? [] : $resource->displayName($variant),
                    'priceMinor' => $unit->finalMinor,
                    'status' => $variant === null ? $stock['product_status'] : ($stock['variants'][(string) $id] ?? AvailabilityService::Unknown),
                    'discountPercent' => $unit->discountPercent(),
                ]);
            }
        }

        return $entries;
    }

    /** @param array<string, mixed> $payload */
    private function withCommercialProjection(array $payload, UnitPrice $unit, array $stock, ?ProductVariant $variant): array
    {
        $summary = [
            'basePrice' => (float) Money::fromMinorUnits($unit->baseMinor)->toString(),
            'effectivePrice' => (float) Money::fromMinorUnits($unit->finalMinor)->toString(),
            'discountAmount' => (float) Money::fromMinorUnits($unit->discountMinor())->toString(),
            'discountPercent' => $unit->discountPercent(),
            'source' => $unit->source,
            'status' => $unit->status,
            'currency' => $unit->currency,
            'priceListCode' => $unit->priceListCode,
            'promotionId' => $unit->promotionId === null ? null : (string) $unit->promotionId,
            'startsAt' => $unit->startsAt?->toIso8601String(),
            'endsAt' => $unit->endsAt?->toIso8601String(),
            'tier' => $unit->tier,
            'applied' => $unit->applied,
            'rejected' => $unit->rejected,
        ];
        $variantId = $variant === null ? null : (string) $variant->id;
        $payload['price'] = $summary['effectivePrice'];
        $payload['priceMinor'] = $unit->finalMinor;
        $payload['originalPrice'] = $unit->discountMinor() > 0 ? $summary['basePrice'] : null;
        $payload['discountPercent'] = $unit->discountMinor() > 0 ? $summary['discountPercent'] : 0;
        $payload['discountStatus'] = $unit->status;
        $payload['pricing'] = $summary;
        $payload['availability'] = array_merge($stock, [
            'status' => $variant === null ? $stock['product_status'] : ($stock['variants'][$variantId] ?? AvailabilityService::Unknown),
            'available_qty' => $variant === null
                ? (int) $stock['product_qty']
                : (int) ($stock['variant_qty'][$variantId] ?? 0),
        ]);

        return $payload;
    }

    /**
     * Legacy variants may only have raw combination axes and no typed attribute
     * definition. Expose those real values through the same facet contract rather
     * than maintaining a parallel filter vocabulary.
     *
     * @param Collection<int, array<string, mixed>> $entries
     * @param Collection<int, AttributeDefinition> $definitions
     * @return list<array<string, mixed>>
     */
    private function legacyFacets(Collection $entries, Collection $definitions): array
    {
        $definitionCodes = $definitions->pluck('code')->all();
        $groups = [];
        foreach ($entries as $entry) {
            $variant = $entry['variant'];
            if (! $variant instanceof ProductVariant) {
                continue;
            }
            foreach ((array) ($variant->combination ?? []) as $axis => $raw) {
                $code = (string) $axis;
                if (! is_scalar($raw) || in_array($code, $definitionCodes, true)) {
                    continue;
                }
                $value = trim((string) $raw);
                if ($value === '') {
                    continue;
                }

                $label = ProductResource::combinationAxisLabel($code);
                $localized = ['hy' => $value, 'ru' => $value];
                foreach ($entry['specs'] as $spec) {
                    if ($spec['key'] === $label) {
                        $localized = $spec['value'];
                        break;
                    }
                }
                $groupKey = $code.'\0'.$value;
                if (! isset($groups[$groupKey])) {
                    $hex = $variant->color_hex;
                    $groups[$groupKey] = [
                        'axis' => $code,
                        'value' => $value,
                        'label' => $label,
                        'localized' => $localized,
                        'colorHex' => $hex !== null && in_array(strtolower($code), ['color', 'colour', 'finish', 'shade', 'hue', 'paint'], true)
                            ? '#'.ltrim((string) $hex, '#') : null,
                        'count' => 0,
                    ];
                }
                $groups[$groupKey]['count']++;
            }
        }

        $facets = [];
        foreach ($groups as $group) {
            $facets[$group['axis']][] = $group;
        }
        ksort($facets);

        $out = [];
        foreach ($facets as $axis => $options) {
            usort($options, fn (array $a, array $b): int => strcmp($a['value'], $b['value']));
            $out[] = [
                'id' => 'legacy:'.$axis,
                'code' => $axis,
                'type' => AttributeType::Select->value,
                'unit' => null,
                'label' => ProductResource::combinationAxisLabel($axis),
                'options' => array_map(fn (array $option): array => [
                    'id' => 'legacy:'.$axis.':'.$option['value'],
                    'value' => $option['value'],
                    'label' => $option['localized'],
                    'colorHex' => $option['colorHex'],
                    'specKey' => $option['label']['hy'].'::'.$option['localized']['hy'],
                    'count' => $option['count'],
                ], $options),
            ];
        }

        return $out;
    }

    /** @param array<string, mixed> $entry */
    private function matches(array $entry, array $filters): bool
    {
        $payload = $entry['payload'];
        if (isset($filters['minPrice']) && is_numeric($filters['minPrice'])
            && $entry['priceMinor'] < (int) round((float) $filters['minPrice'] * 100)) {
            return false;
        }
        if (isset($filters['maxPrice']) && is_numeric($filters['maxPrice'])
            && $entry['priceMinor'] > (int) round((float) $filters['maxPrice'] * 100)) {
            return false;
        }
        if (! empty($filters['inStock']) && $entry['status'] !== AvailabilityService::Available) {
            return false;
        }
        if (! empty($filters['discounted']) && $entry['discountPercent'] <= 0) {
            return false;
        }
        if (! empty($filters['q']) && ! $this->matchesSearch($entry, (string) $filters['q'])) {
            return false;
        }
        if (! empty($filters['attributes']) && ! $this->matchesAttributes($entry['attributes'], $filters['attributes'])) {
            return false;
        }
        if (! empty($filters['specKeys']) && ! $this->matchesSpecs($entry['specs'], $filters['specKeys'])) {
            return false;
        }

        return true;
    }

    /** @param array<string, mixed> $entry */
    private function matchesSearch(array $entry, string $term): bool
    {
        $needle = mb_strtolower(trim($term));
        if ($needle === '') {
            return true;
        }
        $product = $entry['product'];
        $variant = $entry['variant'];
        $haystack = [
            $product->sku, $product->manufacturer_model,
            ...array_values($product->localized('name')),
            ...array_values($product->localized('description')),
            ...array_values($entry['label']),
            ...($variant === null ? [] : [$variant->sku, ...array_values((array) $variant->combination)]),
        ];
        foreach ($entry['specs'] as $spec) {
            $haystack[] = $spec['key']['hy'];
            $haystack[] = $spec['key']['ru'];
            $haystack[] = $spec['value']['hy'];
            $haystack[] = $spec['value']['ru'];
        }

        foreach ($haystack as $value) {
            if (is_string($value) && str_contains(mb_strtolower($value), $needle)) {
                return true;
            }
        }

        return false;
    }

    /** @param array<string, mixed> $attributes */
    private function matchesAttributes(array $attributes, array $filters): bool
    {
        foreach ($filters as $code => $expected) {
            if (! array_key_exists($code, $attributes)) {
                return false;
            }
            $actual = $attributes[$code];
            if (is_array($expected) && isset($expected['min'])) {
                if (! is_numeric($actual) || (float) $actual < (float) $expected['min']) {
                    return false;
                }
                if (isset($expected['max']) && (float) $actual > (float) $expected['max']) {
                    return false;
                }
                continue;
            }
            if (is_array($actual)) {
                $wanted = array_map('strval', (array) $expected);
                if (array_intersect($wanted, array_map('strval', $actual)) === []) {
                    return false;
                }
            } elseif (is_bool($actual)) {
                if ((bool) $actual !== filter_var($expected, FILTER_VALIDATE_BOOLEAN)) {
                    return false;
                }
            } elseif (is_numeric($actual) && is_numeric($expected)) {
                if ((float) $actual !== (float) $expected) {
                    return false;
                }
            } elseif (mb_strtolower((string) $actual) !== mb_strtolower((string) $expected)) {
                return false;
            }
        }

        return true;
    }

    /** @param list<array{key: array<string,string>, value: array<string,string>}> $specs */
    private function matchesSpecs(array $specs, array $filters): bool
    {
        foreach ($specs as $spec) {
            $key = $spec['key']['hy'].'::'.$spec['value']['hy'];
            if (in_array($key, $filters, true)) {
                return true;
            }
        }

        return false;
    }

    /** @param array<string, mixed> $filters */
    private function sorter(array $filters): \Closure
    {
        $sort = (string) ($filters['sort'] ?? 'relevance');
        $locale = (string) ($filters['locale'] ?? 'hy');
        $term = mb_strtolower(trim((string) ($filters['q'] ?? '')));

        return function (array $a, array $b) use ($sort, $locale, $term): int {
            $comparison = match ($sort) {
                'price_asc' => $a['priceMinor'] <=> $b['priceMinor'],
                'price_desc' => $b['priceMinor'] <=> $a['priceMinor'],
                'newest' => ($b['product']->published_at?->timestamp ?? 0) <=> ($a['product']->published_at?->timestamp ?? 0),
                'featured' => (int) $b['product']->is_featured <=> (int) $a['product']->is_featured
                    ?: (int) $a['product']->sort_order <=> (int) $b['product']->sort_order,
                'name' => mb_strtolower($a['label'][$locale] ?? $a['payload']['name'][$locale])
                    <=> mb_strtolower($b['label'][$locale] ?? $b['payload']['name'][$locale]),
                'delivery_asc' => (int) ($a['status'] !== AvailabilityService::Available)
                    <=> (int) ($b['status'] !== AvailabilityService::Available),
                default => $term === '' ? 0 : $this->relevance($b, $term) <=> $this->relevance($a, $term),
            };

            return $comparison !== 0 ? $comparison : strcmp($a['key'], $b['key']);
        };
    }

    /** @param array<string, mixed> $entry */
    private function relevance(array $entry, string $term): int
    {
        $variant = $entry['variant'];
        if ($variant !== null && mb_strtolower($variant->sku) === $term) {
            return 4;
        }
        if (mb_strtolower($entry['product']->sku) === $term) {
            return 3;
        }
        if (mb_strtolower((string) $entry['product']->manufacturer_model) === $term) {
            return 2;
        }

        return 1;
    }
}
