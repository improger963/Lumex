<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\SetProductStatus;
use App\Actions\Catalog\UpsertProduct;
use App\Enums\ProductStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminProductQueryRequest;
use App\Http\Requests\ProductRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Services\Catalog\CatalogQueryService;
use App\Services\Inventory\AvailabilityService;
use App\Services\Pricing\AdminProductPricingProjector;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Product administration (V3 §15).
 *
 * Full CRUD plus the draft → published → archived lifecycle (§07). Listing
 * includes drafts/archived (unlike the public catalog) and is searchable and
 * filterable. Every write goes through an Action that emits an audited,
 * after-commit event; the response is an explicit ProductResource built with the
 * admin flag, and the confidential cost/margin block only appears when the actor
 * holds products.costPrice — the server decides, the payload cannot opt in.
 *
 * Stock, discount, price-bound and category-subtree predicates are delegated to
 * {@link CatalogQueryService} so the directory and the storefront can never
 * disagree about what "in stock", "discounted" or "this category" mean.
 */
final class AdminProductController extends Controller
{
    public function __construct(
        private readonly UpsertProduct $upsert,
        private readonly SetProductStatus $setStatus,
        private readonly CatalogQueryService $catalog,
        private readonly AvailabilityService $availability,
        private readonly AdminProductPricingProjector $pricing,
    ) {}

    public function index(AdminProductQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Product::class);

        $query = Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options', ]);

        $status = (string) $request->input('status', '');
        if ($status !== '' && $status !== 'all') {
            $query->where('status', $status);
        } elseif (filter_var($request->input('archived', false), FILTER_VALIDATE_BOOLEAN)) {
            // The directory's own archive toggle: archived rows are withdrawn from
            // the working list and only surface when the operator asks for them.
            $query->where('status', ProductStatus::Archived->value);
        } else {
            $query->where('status', '!=', ProductStatus::Archived->value);
        }

        if (($categoryId = $request->input('categoryId')) !== null) {
            $query->whereIn('category_id', $this->catalog->categorySubtree((int) $categoryId));
        }
        // Exact-id narrowing for consumers that only need specific rows (F32).
        if ($request->filled('ids') && is_array($request->input('ids'))) {
            $query->whereIn('id', array_map('intval', $request->input('ids')));
        }
        if (($brandId = $request->input('brandId')) !== null) {
            $query->where('brand_id', (int) $brandId);
        }
        if ($request->filled('featured')) {
            $query->where('is_featured', filter_var($request->input('featured'), FILTER_VALIDATE_BOOLEAN));
        }
        if (is_numeric($request->input('minPrice'))) {
            $query->where('base_price_minor', '>=', (int) round((float) $request->input('minPrice') * 100));
        }
        if (is_numeric($request->input('maxPrice'))) {
            $query->where('base_price_minor', '<=', (int) round((float) $request->input('maxPrice') * 100));
        }
        if (filter_var($request->input('inStock', false), FILTER_VALIDATE_BOOLEAN)) {
            $this->catalog->applySellableStock($query);
        }
        if (filter_var($request->input('discounted', false), FILTER_VALIDATE_BOOLEAN)) {
            $this->catalog->applyDiscounted($query);
        }
        $stockLevel = (string) $request->input('stock', '');
        if ($stockLevel === 'low' || $stockLevel === 'out') {
            $this->catalog->applyStockLevel($query, $stockLevel);
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            // The internal code is a deterministic projection of the primary key
            // (Product::internalCode()), so searching "LX-10005" has to find the
            // row whose id is 6 — resolving the code back to its id here keeps
            // the directory and the editor on the same single source of truth.
            $internalId = Product::idFromInternalCode($q);
            $variantInternalId = ProductVariant::idFromInternalCode($q);
            $query->where(function (mixed $w) use ($q, $like, $internalId, $variantInternalId): void {
                $w->where('sku', $q)->orWhere('sku', 'like', $like)
                    ->orWhere('manufacturer_model', 'like', $like)
                    // A scannable code finds the record exactly, not only by fragment.
                    ->orWhere('barcode', $q)
                    // The record code the directory displays and copies to the clipboard:
                    // typing it must find the product, which is why a bare number is
                    // matched as an id as well as against the text fields.
                    ->orWhere('id', is_numeric($q) ? (int) $q : -1)
                    ->orWhere('id', $internalId ?? -1)
                    ->orWhereHas('translations', fn (mixed $t) => $t->where('name', 'like', $like))
                    // Variants are managed inside their family and the parent picker
                    // searches the fields the operator actually reads, so a variant
                    // SKU, barcode or LX code has to surface its parent (§2, §6).
                    ->orWhereHas('variants', fn (mixed $v) => $v
                        ->where('sku', 'like', $like)
                        ->orWhere('barcode', $q)
                        ->orWhere('id', $variantInternalId ?? -1));
            });
        }
        // Parent-candidate mode (§2): the picker may only offer records that can host a
        // family. Archived rows are already excluded by the status branch above; what
        // is left is the record being edited (self-reference) and a product that is
        // itself the retained provenance of a variant — promoting that one would nest
        // two families the projections cannot resolve.
        if (filter_var($request->input('forParent', false), FILTER_VALIDATE_BOOLEAN)) {
            $query->whereNotExists(fn ($not) => $not->select(DB::raw(1))
                ->from('product_variants')
                ->whereColumn('product_variants.origin_product_id', 'products.id'));
            if (($exclude = (int) $request->input('excludeProductId', 0)) > 0) {
                $query->where('id', '!=', $exclude);
            }
        }
        $this->applyHealthFilter($query, (string) $request->input('health', ''), $request->user()->canPermission('products.costPrice'));

        match ((string) $request->input('sort', 'updated')) {
            'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'price_asc' => $query->orderBy('base_price_minor')->orderBy('id'),
            'price_desc' => $query->orderByDesc('base_price_minor')->orderBy('id'),
            'name' => $query->orderBy('sku')->orderBy('id'),
            'internalCode_asc' => $query->orderBy('id'),
            'internalCode_desc' => $query->orderByDesc('id'),
            default => $query->orderByDesc('updated_at')->orderByDesc('id'),
        };

        $perPage = (int) $request->input('pageSize', 25);
        $paginator = $query->paginate(min($perPage, (int) config('lumex.pagination.max_per_page', 100)))->withQueryString();
        $admin = $request->user()->canPermission('products.costPrice');
        // Physical stock comes from the inventory engine and is appended beside
        // the product's commercial availability setting — never merged into it.
        $availability = $this->availability->forProducts($paginator->getCollection()->pluck('id')->all());

        // The directory surfaces the SAME engine-resolved price the storefront
        // charges: effective unit price, original price, discount and profit/margin
        // measured on the effective selling price. PricingEngine is the only source
        // (§03/§26); resolved for the whole page in one batch, never per row.
        $pricing = $this->pricing->forProducts($paginator->getCollection(), $request->user());

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (Product $p) => $this->payload($p, $request, $admin, $availability[(string) $p->id] ?? null, $pricing[(string) $p->id] ?? []),
        ));
    }

    /**
     * ProductResource plus the authoritative inventory availability read model.
     *
     * @param  array{status: string, variants: array<string, string>, available_qty: int}|null  $availability
     * @return array<string, mixed>
     */
    private function payload(Product $product, Request $request, bool $admin, ?array $availability = null, array $pricing = []): array
    {
        $payload = ProductResource::make($product, $admin)->resolve($request);
        $payload['availability'] = $availability ?? $this->availability->forProduct((int) $product->id);

        // Merge the authoritative engine projection last: it overrides `price` with
        // the effective selling price, adds the discount/pricing block and re-bases
        // profit/margin, without touching the stored base price the editor writes.
        return array_merge($payload, $pricing);
    }

    /**
     * Catalogue-health chips. Each one is a real, checkable defect:
     *
     * - `missingPhotos` — the product has no image rows at all.
     * - `missingPrices` — no positive base price has been configured.
     * - `profitWarnings` — sold at or below cost, a genuine loss that needs no
     *   invented threshold. The finance-aware warning (shipping, payment fees,
     *   packaging, minimum margin) stays the client's decision tool on the
     *   product page, where the operator's finance settings are already loaded;
     *   reproducing it here would mean guessing those numbers server-side.
     */
    private function applyHealthFilter(Builder $query, string $health, bool $canSeeCost): void
    {
        if ($health === 'missingPhotos') {
            $query->whereDoesntHave('images');

            return;
        }
        if ($health === 'missingPrices') {
            $query->where('base_price_minor', '<=', 0);

            return;
        }
        if ($health === 'profitWarnings' && $canSeeCost) {
            $query->whereNotNull('cost_price_minor')
                ->whereColumn('cost_price_minor', '>=', 'base_price_minor');
        }
    }

    public function preview(Request $request, string $slug): JsonResponse
    {
        $product = Product::query()->where('slug', $slug)->firstOrFail();
        $this->authorize('view', $product);
        $product->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options']);

        // Staff can preview a draft without exposing it through the public API.
        return response()->json($this->payload($product, $request, false, null, $this->pricing->forProduct($product, $request->user())));
    }

    public function show(Request $request, Product $product): JsonResponse
    {
        $this->authorize('view', $product);
        $product->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options']);

        return response()->json($this->payload($product, $request, $request->user()->canPermission('products.costPrice'), null, $this->pricing->forProduct($product, $request->user())));
    }

    public function store(ProductRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Product::class);

        $product = $this->upsert->handle($actor, null, $request->validated());
        $product->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options']);

        return response()->json($this->payload($product, $request, $actor->canPermission('products.costPrice'), null, $this->pricing->forProduct($product, $actor)), 201);
    }

    public function update(ProductRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $updated = $this->upsert->handle($actor, $product, $request->validated());
        $updated->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options']);

        return response()->json($this->payload($updated, $request, $actor->canPermission('products.costPrice'), null, $this->pricing->forProduct($updated, $actor)));
    }

    /**
     * Lifecycle transition (§07). POST /admin/catalog/products/{product}/status
     * body: { to: draft|published|archived, expectedVersion? }.
     */
    public function status(Request $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('publish', $product);

        $data = $request->validate([
            'to' => ['required', 'string', 'in:draft,published,archived'],
            'expectedVersion' => ['nullable', 'integer', 'min:1'],
        ]);

        $updated = $this->setStatus->handle($actor, $product, ProductStatus::from($data['to']), isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);
        $updated->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations', 'attributeValues.attribute.options']);

        return response()->json($this->payload($updated, $request, $actor->canPermission('products.costPrice'), null, $this->pricing->forProduct($updated, $actor)));
    }

    /**
     * Bulk lifecycle (§15). POST /admin/catalog/products/bulk
     * body: { ids: int[], to: draft|published|archived }. Publishing an incomplete
     * product fails that item only; the rest still commit.
     */
    public function bulk(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('publish', Product::class);

        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:500'],
            'ids.*' => ['integer', 'exists:products,id'],
            'to' => ['required', 'string', 'in:draft,published,archived'],
        ]);

        $to = ProductStatus::from($data['to']);
        $done = [];
        $failed = [];
        foreach ($data['ids'] as $id) {
            /** @var Product|null $product */
            $product = Product::query()->find($id);
            if ($product === null) {
                $failed[] = ['id' => (string) $id, 'reason' => __('catalog.errors.NOT_FOUND')];

                continue;
            }
            try {
                $this->setStatus->handle($actor, $product, $to);
                $done[] = (string) $product->id;
            } catch (ApiException $e) {
                $failed[] = ['id' => (string) $product->id, 'reason' => $e->getMessage()];
            }
        }

        return response()->json(['updated' => $done, 'failed' => $failed]);
    }

    /**
     * Every product that has ever been on a sales order or a purchase order.
     *
     * GET /admin/catalog/ordered-product-ids → ["12", "41", …]
     *
     * The directory uses this to refuse a SKU change or a delete on a product that
     * real documents already reference: the snapshot on the historic line would stop
     * matching the live record. Variant lines are resolved back to their parent
     * product, because it is the product's identity that is being protected.
     *
     * @return JsonResponse list<string>
     */
    public function orderedProductIds(): JsonResponse
    {
        $this->authorize('viewAny', Product::class);

        $ordered = fn (string $table): QueryBuilder => DB::table($table)
            ->select('product_id as id')
            ->whereNotNull('product_id')
            ->distinct();

        $throughVariant = fn (string $table): QueryBuilder => DB::table($table)
            ->join('product_variants', 'product_variants.id', '=', $table.'.variant_id')
            ->select('product_variants.product_id as id')
            ->whereNotNull($table.'.variant_id')
            ->distinct();

        $ids = $ordered('order_items')
            ->union($throughVariant('order_items'))
            ->union($ordered('purchase_order_items'))
            ->union($throughVariant('purchase_order_items'))
            ->get()
            ->map(fn (object $row) => (string) $row->id)
            ->all();

        return response()->json($ids);
    }
}
