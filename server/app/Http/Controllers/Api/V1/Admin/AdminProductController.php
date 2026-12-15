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
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Product administration (V3 §15).
 *
 * Full CRUD plus the draft → published → archived lifecycle (§07). Listing
 * includes drafts/archived (unlike the public catalog) and is searchable and
 * filterable. Every write goes through an Action that emits an audited,
 * after-commit event; the response is an explicit ProductResource built with the
 * admin flag, and the confidential cost/margin block only appears when the actor
 * holds products.costPrice — the server decides, the payload cannot opt in.
 */
final class AdminProductController extends Controller
{
    public function __construct(
        private readonly UpsertProduct $upsert,
        private readonly SetProductStatus $setStatus,
    ) {}

    public function index(AdminProductQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Product::class);

        $query = Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants']);

        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($categoryId = $request->input('categoryId')) !== null) {
            $query->where('category_id', (int) $categoryId);
        }
        if (($brandId = $request->input('brandId')) !== null) {
            $query->where('brand_id', (int) $brandId);
        }
        if ($request->filled('featured')) {
            $query->where('is_featured', filter_var($request->input('featured'), FILTER_VALIDATE_BOOLEAN));
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(function (mixed $w) use ($q, $like): void {
                $w->where('sku', $q)->orWhere('sku', 'like', $like)
                    ->orWhere('manufacturer_model', 'like', $like)
                    ->orWhereHas('translations', fn (mixed $t) => $t->where('name', 'like', $like));
            });
        }

        match ((string) $request->input('sort', 'updated')) {
            'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'price_asc' => $query->orderBy('base_price_minor')->orderBy('id'),
            'price_desc' => $query->orderByDesc('base_price_minor')->orderBy('id'),
            'name' => $query->orderBy('sku')->orderBy('id'),
            default => $query->orderByDesc('updated_at')->orderByDesc('id'),
        };

        $perPage = (int) $request->input('pageSize', 25);
        $paginator = $query->paginate(min($perPage, (int) config('lumex.pagination.max_per_page', 100)))->withQueryString();
        $admin = $request->user()->canPermission('products.costPrice');

        return response()->json(PaginatedResource::encode($paginator, fn (Product $p) => ProductResource::make($p, $admin)->resolve($request)));
    }

    public function show(Request $request, Product $product): JsonResponse
    {
        $this->authorize('view', $product);
        $product->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants', 'attributeValues.attribute.translations', 'attributeValues.option.translations']);

        return response()->json(ProductResource::make($product, $request->user()->canPermission('products.costPrice'))->resolve($request));
    }

    public function store(ProductRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Product::class);

        $product = $this->upsert->handle($actor, null, $request->validated());
        $product->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants']);

        return response()->json(ProductResource::make($product, $actor->canPermission('products.costPrice'))->resolve($request), 201);
    }

    public function update(ProductRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $updated = $this->upsert->handle($actor, $product, $request->validated());
        $updated->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants']);

        return response()->json(ProductResource::make($updated, $actor->canPermission('products.costPrice'))->resolve($request));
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
        $updated->load(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants']);

        return response()->json(ProductResource::make($updated, $actor->canPermission('products.costPrice'))->resolve($request));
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
}
