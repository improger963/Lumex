<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\ConvertProductToVariant;
use App\Http\Controllers\Controller;
use App\Http\Requests\ConvertProductToVariantRequest;
use App\Http\Resources\ProductVariantResource;
use App\Models\Product;
use App\Models\User;
use Illuminate\Http\JsonResponse;

/**
 * Product → variant conversion (unified catalog creation, §5).
 *
 * Two verbs, both guarded by the same `products` capability and by the product
 * policy on BOTH records: the operator must be allowed to edit the product being
 * retired and the family it joins. `preview` writes nothing — it returns the
 * planned identity, the stock that will move, the live references that will be
 * re-pointed, the preserved history and every blocking condition, so the dialog
 * can only be confirmed on a real answer.
 */
final class AdminProductConversionController extends Controller
{
    public function __construct(private readonly ConvertProductToVariant $convert) {}

    public function preview(ConvertProductToVariantRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);
        $parent = $this->convert->resolveParent($request->validated());
        if ($parent !== null) {
            $this->authorize('update', $parent);
        }

        return response()->json($this->convert->preview($actor, $product, $request->validated()));
    }

    public function store(ConvertProductToVariantRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $product);
        $parent = $this->convert->resolveParent($request->validated());
        if ($parent !== null) {
            $this->authorize('update', $parent);
        }

        $result = $this->convert->handle($actor, $product, $request->validated());

        return response()->json([
            'variant' => ProductVariantResource::make($result['variant'], $actor->canPermission('products.costPrice'))->resolve($request),
            'parentProductId' => (string) $result['parent']->id,
            'convertedProductId' => (string) $result['source']->id,
        ], 201);
    }
}
