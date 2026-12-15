<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\AddProductImage;
use App\Actions\Catalog\DeleteProductImage;
use App\Http\Controllers\Controller;
use App\Http\Requests\ProductImageRequest;
use App\Http\Resources\ProductImageResource;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Product media administration (V3 §12 / §15).
 *
 * Images attach either from an upload or a reference to an already-stored asset.
 * AddProductImage validates that an upload really decodes as an image and stores
 * it on the configured disk under a safe, generated path (§12) — client-supplied
 * filenames never reach the filesystem. Deletion is reference-aware so a shared
 * asset still used by another product is not physically removed (§12). Protected
 * by the `products` capability via the parent product policy.
 */
final class AdminProductMediaController extends Controller
{
    public function __construct(
        private readonly AddProductImage $add,
        private readonly DeleteProductImage $remove,
    ) {}

    public function index(Request $request, Product $product): JsonResponse
    {
        $this->authorize('view', $product);

        $images = $product->images()->orderBy('sort_order')->orderBy('id')->get();

        return response()->json([
            'items' => $images->map(fn (ProductImage $i) => ProductImageResource::make($i)->resolve($request))->all(),
        ]);
    }

    public function store(ProductImageRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $image = $this->add->handle($actor, $product, $request->validated());

        return response()->json(ProductImageResource::make($image)->resolve($request), 201);
    }

    public function destroy(Request $request, Product $product, ProductImage $image): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);

        $this->remove->handle($actor, $product, $image);

        return response()->json(null, 204);
    }
}
