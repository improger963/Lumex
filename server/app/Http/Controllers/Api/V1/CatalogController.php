<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\CatalogQueryRequest;
use App\Http\Resources\BrandResource;
use App\Http\Resources\CategoryResource;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductResource;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductRelation;
use App\Services\Catalog\CatalogFilterService;
use App\Services\Catalog\CatalogQueryService;
use App\Services\Inventory\AvailabilityService;
use App\Support\CatalogCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Public catalog read API (V3 §14).
 *
 * Every response here is storefront-safe: only published entities are ever
 * returned, resources are projected through explicit API Resources (no raw
 * models leak), supplier/cost fields are structurally absent (ProductResource
 * has no $admin flag here, so cost and source refs are never resolved), and
 * stock truth now comes from the inventory engine as a derived availability
 * tri-state — never a fabricated quantity (V4 §21). Read projections stay
 * Redis-cached with bounded TTLs (§24/§25); invalidation happens after-commit
 * in the write Actions, so a stale state can never be re-cached.
 */
final class CatalogController extends Controller
{
    public function __construct(
        private readonly CatalogQueryService $query,
        private readonly CatalogFilterService $filters,
        private readonly CatalogCache $cache,
        private readonly AvailabilityService $availability,
    ) {}

    /** Public-safe availability row for one product (§21 tri-state). */
    private function availabilityRow(int $productId, array $map): array
    {
        return $map[(string) $productId] ?? ['status' => AvailabilityService::Unknown, 'variants' => []];
    }

    /** GET /catalog/products — paginated, filterable product list. */
    public function indexProduct(CatalogQueryRequest $request): JsonResponse
    {
        $filters = $request->filters();
        $page = (int) $request->input('page', 1);
        $pageSize = (int) $request->input('pageSize', (int) config('lumex.catalog.per_page', 24));
        $key = $this->listKey('products', $filters, $page, $pageSize);

        $envelope = $this->cache->remember('product', $key, (int) config('lumex.catalog.cache.product_ttl', 600), function () use ($filters, $pageSize, $request): array {
            $paginator = $this->query->paginate($filters, true, $pageSize);
            $map = $this->availability->forProducts($paginator->getCollection()->pluck('id')->all());

            return PaginatedResource::encode($paginator, fn (Product $p) => ProductResource::make($p)->resolve($request)
                + ['availability' => $this->availabilityRow((int) $p->id, $map)]);
        });

        return response()->json($envelope);
    }

    /** GET /catalog/products/{identifier} — resolve by slug, SKU or id. */
    public function showProduct(Request $request, string $identifier): JsonResponse
    {
        // Cache the resolved public projection (a plain array), never the model.
        // A null result is treated as a miss so a not-found is never poisoned.
        $projection = $this->cache->rememberEntity('product', $identifier, (int) config('lumex.catalog.cache.product_ttl', 600), function () use ($identifier, $request): ?array {
            $product = $this->query->resolveIdentifier($identifier, true);
            if ($product === null) {
                return null;
            }

            return ProductResource::make($product)->resolve($request)
                + ['availability' => $this->availability->forProduct((int) $product->id)];
        });

        if ($projection === null) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        return response()->json($projection);
    }

    /** GET /catalog/categories — published category tree (flat, parent-aware). */
    public function indexCategory(Request $request): JsonResponse
    {
        $items = $this->cache->remember('category', 'tree', (int) config('lumex.catalog.cache.category_ttl', 900), function () use ($request): array {
            return Category::query()
                ->published()
                ->withCount(['products' => fn ($q) => $q->published()])
                ->orderBy('depth')->orderBy('sort_order')->orderBy('id')
                ->get()
                ->map(fn (Category $c) => CategoryResource::make($c)->resolve($request))
                ->all();
        });

        return response()->json(['items' => $items]);
    }

    /** GET /catalog/categories/{identifier} — published category by slug or id. */
    public function showCategory(Request $request, string $identifier): JsonResponse
    {
        $query = Category::query()->published()->withCount(['products' => fn ($q) => $q->published()]);
        $category = ctype_digit($identifier) ? $query->where('id', (int) $identifier)->first() : null;
        $category ??= Category::query()->published()->where('slug', $identifier)
            ->withCount(['products' => fn ($q) => $q->published()])->first();

        if ($category === null) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        return response()->json(CategoryResource::make($category)->resolve($request));
    }

    /** GET /catalog/brands — published brands. */
    public function indexBrand(Request $request): JsonResponse
    {
        $items = $this->cache->remember('brand', 'list', (int) config('lumex.catalog.cache.brand_ttl', 900), function () use ($request): array {
            return Brand::query()
                ->published()
                ->withCount(['products' => fn ($q) => $q->published()])
                ->orderBy('sort_order')->orderBy('name')
                ->get()
                ->map(fn (Brand $b) => BrandResource::make($b)->resolve($request))
                ->all();
        });

        return response()->json(['items' => $items]);
    }

    /** GET /catalog/brands/{identifier} — published brand by slug or id. */
    public function showBrand(Request $request, string $identifier): JsonResponse
    {
        $query = Brand::query()->published()->withCount(['products' => fn ($q) => $q->published()]);
        $brand = ctype_digit($identifier) ? $query->where('id', (int) $identifier)->first() : null;
        $brand ??= Brand::query()->published()->where('slug', $identifier)
            ->withCount(['products' => fn ($q) => $q->published()])->first();

        if ($brand === null) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        return response()->json(BrandResource::make($brand)->resolve($request));
    }

    /** GET /catalog/search — MySQL search over names / SKU / model (§16). */
    public function search(CatalogQueryRequest $request): JsonResponse
    {
        $filters = $request->filters();
        $filters['q'] = (string) $request->input('q', '');
        $page = (int) $request->input('page', 1);
        $pageSize = (int) $request->input('pageSize', (int) config('lumex.catalog.per_page', 24));
        $key = $this->listKey('search', $filters, $page, $pageSize);

        $envelope = $this->cache->remember('search', $key, (int) config('lumex.catalog.cache.product_ttl', 600), function () use ($filters, $pageSize, $request): array {
            $paginator = $this->query->paginate($filters, true, $pageSize);
            $map = $this->availability->forProducts($paginator->getCollection()->pluck('id')->all());

            return PaginatedResource::encode($paginator, fn (Product $p) => ProductResource::make($p)->resolve($request)
                + ['availability' => $this->availabilityRow((int) $p->id, $map)]);
        });

        return response()->json($envelope);
    }

    /** GET /catalog/filters — category-scoped facets (§17). */
    public function filters(CatalogQueryRequest $request): JsonResponse
    {
        $filters = $request->filters();
        $key = 'facets:'.md5(json_encode($filters, JSON_UNESCAPED_UNICODE) ?: '');

        $facets = $this->cache->remember('filters', $key, (int) config('lumex.catalog.cache.filters_ttl', 120), fn (): array => $this->filters->facets($filters));

        return response()->json($facets);
    }

    /** GET /catalog/products/{identifier}/related — verified related products (§13). */
    public function related(Request $request, string $identifier): JsonResponse
    {
        $product = $this->query->resolveIdentifier($identifier, true);
        if (! $product instanceof Product) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        $neighborIds = ProductRelation::query()
            ->where('is_active', true)
            ->where(fn ($q) => $q->where('source_product_id', $product->id)->orWhere('target_product_id', $product->id))
            ->get(['source_product_id', 'target_product_id'])
            ->flatMap(fn (ProductRelation $r) => [$r->source_product_id, $r->target_product_id])
            ->unique()
            ->reject(fn (int $id) => $id === (int) $product->id)
            ->values()
            ->all();

        $neighbors = $neighborIds === [] ? collect() : Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants'])
            ->published()
            ->whereIn('id', $neighborIds)
            ->get();
        $map = $this->availability->forProducts($neighbors->pluck('id')->all());
        $items = $neighbors
            ->map(fn (Product $p) => ProductResource::make($p)->resolve($request)
                + ['availability' => $this->availabilityRow((int) $p->id, $map)])
            ->all();

        return response()->json(['items' => $items]);
    }

    /**
     * Deterministic cache key for a list/search page. Locale is intentionally
     * excluded: ProductResource emits every locale, so one projection serves all.
     *
     * @param  array<string, mixed>  $filters
     */
    private function listKey(string $prefix, array $filters, int $page, int $pageSize): string
    {
        return $prefix.':'.md5(json_encode([$filters, $page, $pageSize], JSON_UNESCAPED_UNICODE) ?: '');
    }
}
