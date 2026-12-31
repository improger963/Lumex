<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\OrderStatus;
use App\Enums\ProductStatus;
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
use App\Models\PricingRevision;
use App\Models\User;
use App\Services\Catalog\ExpandedCatalogService;
use App\Services\Catalog\CatalogFilterService;
use App\Services\Catalog\CatalogQueryService;
use App\Services\Inventory\AvailabilityService;
use App\Services\Pricing\PricingContext;
use App\Support\CatalogCache;
use App\Support\PricingCache;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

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
        private readonly ExpandedCatalogService $expanded,
        private readonly PricingCache $pricingCache,
    ) {}

    /** Public-safe availability row for one product (§21 tri-state + sellable total). */
    private function availabilityRow(int $productId, array $map): array
    {
        return $map[(string) $productId] ?? [
            'status' => AvailabilityService::Unknown,
            'variants' => [],
            'variant_qty' => [],
            'product_qty' => 0,
            'product_status' => AvailabilityService::Unknown,
            'available_qty' => 0,
        ];
    }

    /** GET /catalog/products — paginated, filterable product list. */
    public function indexProduct(CatalogQueryRequest $request): JsonResponse
    {
        $filters = $request->filters();
        $page = (int) $request->input('page', 1);
        $pageSize = (int) $request->input('pageSize', (int) config('lumex.catalog.per_page', 24));
        $context = $this->pricingContext($request);
        $key = $this->listKey('products', $filters, $page, $pageSize, $context);

        $envelope = $this->cache->remember('product', $key, (int) config('lumex.catalog.cache.product_ttl', 600), function () use ($filters, $page, $pageSize, $request, $context): array {
            if (filter_var($filters['expanded'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
                $paginator = $this->expanded->paginate($filters, $context, $pageSize, $page);

                return PaginatedResource::encode($paginator, fn (array $item): array => $item['payload']);
            }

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
                // A product converted into a variant is archived, not deleted: its old
                // URL still answers, handing back the family it joined plus the exact
                // variant, which is the pair the storefront already routes on (§5).
                $converted = $this->query->resolveConvertedIdentifier($identifier);
                if ($converted === null) {
                    return null;
                }

                return ProductResource::make($converted['product'])->resolve($request)
                    + [
                        'availability' => $this->availability->forProduct((int) $converted['product']->id),
                        'redirectSlug' => $converted['product']->slug,
                        'convertedVariantId' => (string) $converted['variant']->id,
                    ];
            }

            return ProductResource::make($product)->resolve($request)
                + ['availability' => $this->availability->forProduct((int) $product->id)];
        });

        if ($projection === null) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        return response()->json($projection);
    }

    /**
     * GET /catalog/products/by-ids?ids[]=…&activeOnly=1
     *
     * The storefront resolves carts, wishlists, comparison sets, recently viewed
     * items and order lines by identifier, so this is the one read that has to
     * answer a list in a single round trip instead of N detail requests.
     *
     * Archived products are never returned — they are withdrawn from the
     * catalog, so a stale id left in someone's cart must surface as "missing"
     * rather than as a product that no longer exists. `activeOnly` narrows to
     * published rows; without it a draft an operator is still editing resolves
     * for the staff who put it there, and checkout validation stays the
     * authority on whether it can actually be bought (§07).
     */
    public function productsByIds(Request $request): JsonResponse
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:200'],
            'ids.*' => ['integer'],
            'activeOnly' => ['nullable', 'boolean'],
        ]);

        $ids = array_values(array_unique(array_map('intval', $data['ids'])));

        $query = Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'attributeValues.attribute.translations', 'attributeValues.option.translations', ])
            ->withReviewStats()
            ->whereIn('id', $ids)
            ->where('status', '!=', ProductStatus::Archived->value);

        if (filter_var($data['activeOnly'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
            $query->published();
        }

        $found = $query->get()->keyBy(fn (Product $p) => (string) $p->id);
        $map = $this->availability->forProducts($found->keys()->all());

        // Caller order wins: the cart renders in basket order, not id order.
        $items = [];
        foreach ($ids as $id) {
            $product = $found->get((string) $id);
            if ($product === null) {
                continue;
            }

            $items[] = ProductResource::make($product)->resolve($request)
                + ['availability' => $this->availabilityRow((int) $product->id, $map)];
        }

        return response()->json(['items' => $items]);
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
        $context = $this->pricingContext($request);
        $key = $this->listKey('search', $filters, $page, $pageSize, $context);

        $envelope = $this->cache->remember('search', $key, (int) config('lumex.catalog.cache.product_ttl', 600), function () use ($filters, $page, $pageSize, $request, $context): array {
            if (filter_var($filters['expanded'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
                $paginator = $this->expanded->paginate($filters, $context, $pageSize, $page);

                return PaginatedResource::encode($paginator, fn (array $item): array => $item['payload']);
            }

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
        $context = $this->pricingContext($request);
        $key = 'facets:'.md5(json_encode([$filters, $this->cacheSalt($context)], JSON_UNESCAPED_UNICODE) ?: '');

        $facets = $this->cache->remember('filters', $key, (int) config('lumex.catalog.cache.filters_ttl', 120), fn (): array => filter_var($filters['expanded'] ?? false, FILTER_VALIDATE_BOOLEAN)
            ? $this->expanded->facets($filters, $context)
            : $this->filters->facets($filters));

        return response()->json($facets);
    }

    /** GET /catalog/sellables?items[]=product:1&items[]=variant:2 — exact identities. */
    public function sellables(Request $request): JsonResponse
    {
        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*' => ['required', 'string', 'regex:/^(product|variant):[1-9]\d*$/'],
        ]);
        $context = $this->pricingContext($request);
        $key = 'sellables:'.md5(json_encode([$data['items'], $this->cacheSalt($context)], JSON_UNESCAPED_UNICODE) ?: '');
        $items = $this->cache->remember('product', $key, (int) config('lumex.catalog.cache.product_ttl', 600),
            fn (): array => array_map(fn (array $item): array => $item['payload'], $this->expanded->sellables($data['items'], $context)));

        return response()->json(['items' => $items]);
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
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'attributeValues.attribute.translations', 'attributeValues.option.translations', ])
            ->withReviewStats()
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

    /** GET /catalog/best-sellers — the real sales ranking (§3 of the V10 brief). */
    public function bestSellers(Request $request): JsonResponse
    {
        $limit = min(max((int) $request->input('limit', 8), 1), 24);

        // Units behind order lines of orders that were not cancelled. There is no
        // synthetic popularity source anywhere in this path: no sales history means
        // an empty list, and the storefront drops the rail rather than showing an
        // arbitrary set under a "popular" heading.
        $rows = DB::table('order_items')
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->where('orders.status', '!=', OrderStatus::Cancelled->value)
            ->groupBy('order_items.product_id')
            ->orderByRaw('SUM(order_items.quantity) DESC')
            ->orderBy('order_items.product_id')
            ->limit($limit)
            ->get(['order_items.product_id', DB::raw('SUM(order_items.quantity) as units')]);

        $unitsById = [];
        foreach ($rows as $row) {
            $unitsById[(string) $row->product_id] = (int) $row->units;
        }

        $products = $this->publishedInOrder(array_keys($unitsById));
        $map = $this->availability->forProducts($products->pluck('id')->all());

        $items = [];
        $unitsSold = 0;
        foreach ($products as $product) {
            $units = $unitsById[(string) $product->id] ?? 0;
            $unitsSold += $units;
            $items[] = ProductResource::make($product)->resolve($request)
                + [
                    'availability' => $this->availabilityRow((int) $product->id, $map),
                    'unitsSold' => $units,
                ];
        }

        return response()->json(['items' => $items, 'unitsSold' => $unitsSold]);
    }

    /**
     * GET /catalog/products/{identifier}/co-purchased — what was actually bought
     * in the same orders (§3). Each item carries `coPurchaseOrders`, the number of
     * separate orders that agree, so the caller can refuse to call one coincidental
     * basket a "frequently bought together" claim.
     */
    public function coPurchased(Request $request, string $identifier): JsonResponse
    {
        $product = $this->query->resolveIdentifier($identifier, true);
        if (! $product instanceof Product) {
            throw new ApiException(404, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        $limit = min(max((int) $request->input('limit', 3), 1), 12);

        $orderIds = DB::table('order_items')
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->where('order_items.product_id', $product->id)
            ->where('orders.status', '!=', OrderStatus::Cancelled->value)
            ->distinct()
            ->pluck('order_items.order_id');

        if ($orderIds->isEmpty()) {
            return response()->json(['items' => [], 'signalOrders' => 0]);
        }

        $rows = DB::table('order_items')
            ->whereIn('order_id', $orderIds->all())
            ->where('product_id', '!=', $product->id)
            ->groupBy('product_id')
            ->orderByRaw('COUNT(DISTINCT order_id) DESC')
            ->orderBy('product_id')
            ->limit($limit)
            ->get(['product_id', DB::raw('COUNT(DISTINCT order_id) as orders_count')]);

        $counts = [];
        foreach ($rows as $row) {
            $counts[(string) $row->product_id] = (int) $row->orders_count;
        }

        $products = $this->publishedInOrder(array_keys($counts));
        $map = $this->availability->forProducts($products->pluck('id')->all());

        $items = [];
        $signalOrders = 0;
        foreach ($products as $item) {
            $orders = $counts[(string) $item->id] ?? 0;
            $signalOrders = max($signalOrders, $orders);
            $items[] = ProductResource::make($item)->resolve($request)
                + [
                    'availability' => $this->availabilityRow((int) $item->id, $map),
                    'coPurchaseOrders' => $orders,
                ];
        }

        return response()->json(['items' => $items, 'signalOrders' => $signalOrders]);
    }

    /**
     * Published products in the order the caller ranked them — a plain `whereIn`
     * would silently re-sort by primary key and throw away the ranking that is the
     * whole point of these two routes.
     *
     * @param  list<int|string>  $ids
     * @return Collection<int, Product>
     */
    private function publishedInOrder(array $ids)
    {
        if ($ids === []) {
            return collect();
        }

        $found = Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'attributeValues.attribute.translations', 'attributeValues.option.translations', ])
            ->withReviewStats()
            ->published()
            ->whereIn('id', $ids)
            ->get()
            ->keyBy(fn (Product $p) => (string) $p->id);

        $ordered = collect();
        foreach ($ids as $id) {
            $product = $found->get((string) $id);
            if ($product !== null) {
                $ordered->push($product);
            }
        }

        return $ordered;
    }

    /**
     * Deterministic cache key for a list/search page. Locale is intentionally
     * excluded: ProductResource emits every locale, so one projection serves all.
     *
     * @param  array<string, mixed>  $filters
     */
    private function listKey(string $prefix, array $filters, int $page, int $pageSize, ?PricingContext $context = null): string
    {
        return $prefix.':'.md5(json_encode([$filters, $page, $pageSize, $this->cacheSalt($context)], JSON_UNESCAPED_UNICODE) ?: '');
    }

    private function pricingContext(Request $request): PricingContext
    {
        try {
            $user = $request->user('sanctum');
        } catch (\Throwable) {
            $user = null;
        }

        return $user instanceof User ? PricingContext::forUser($user) : PricingContext::guest();
    }

    /** @return array<string, int|string|null> */
    private function cacheSalt(?PricingContext $context): array
    {
        return [
            'buyer' => $context === null ? null : $this->pricingCache->segment($context),
            'pricing_revision' => PricingRevision::current('global'),
            'product_version' => $this->cache->version('product'),
            'availability_version' => $this->cache->version('availability'),
            'filters_version' => $this->cache->version('filters'),
            'search_version' => $this->cache->version('search'),
        ];
    }
}
