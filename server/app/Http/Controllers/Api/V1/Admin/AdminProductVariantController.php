<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\DeleteVariant;
use App\Actions\Catalog\UpsertVariant;
use App\Http\Controllers\Controller;
use App\Http\Requests\ProductVariantRequest;
use App\Http\Resources\ProductVariantResource;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Variant administration (V3 §11 / §15).
 *
 * A variant is a sellable SKU-level identity (colour / finish / size) hanging off
 * a parent product; its combination key is derived server-side and duplicates are
 * refused (§11). Stock is intentionally NOT touched here — inventory is Backend
 * V4 (§23), so a variant only carries identity, price delta and media hints.
 * Route protection is the `products` capability.
 */
final class AdminProductVariantController extends Controller
{
    public function __construct(
        private readonly UpsertVariant $upsert,
        private readonly DeleteVariant $delete,
    ) {}

    public function index(Request $request, Product $product): JsonResponse
    {
        $this->authorize('view', $product);

        $variants = $product->variants()->orderBy('sort_order')->orderBy('id')->get();
        // Same gating as the product projection: the per-variant purchase cost
        // appears only for actors holding products.costPrice.
        $admin = $request->user()->canPermission('products.costPrice');

        return response()->json([
            'items' => $variants->map(fn (ProductVariant $v) => ProductVariantResource::make($v, $admin)->resolve($request))->all(),
        ]);
    }

    public function store(ProductVariantRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $variant = $this->upsert->handle($actor, $product, null, $request->validated());

        return response()->json(
            ProductVariantResource::make($variant, $actor->canPermission('products.costPrice'))->resolve($request),
            201,
        );
    }

    public function update(ProductVariantRequest $request, Product $product, ProductVariant $variant): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $updated = $this->upsert->handle($actor, $product, $variant, $request->validated());

        return response()->json(
            ProductVariantResource::make($updated, $actor->canPermission('products.costPrice'))->resolve($request),
        );
    }

    public function destroy(Request $request, Product $product, ProductVariant $variant): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $this->delete->handle($actor, $product, $variant);

        return response()->json(null, 204);
    }
}
