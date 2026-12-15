<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\AttachRelation;
use App\Actions\Catalog\DetachRelation;
use App\Http\Controllers\Controller;
use App\Http\Requests\ProductRelationRequest;
use App\Http\Resources\ProductRelationResource;
use App\Models\Product;
use App\Models\ProductRelation;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Product relationship administration (V3 §13 / §15).
 *
 * Six directed relation types (related, accessory, compatible, replacement,
 * complementary, required_component). AttachRelation refuses self-references and
 * duplicate (source, target, type) edges (§13); compatibility claims are stored
 * with a verification source so unverified assertions can be filtered. Deleting an
 * edge never touches the products themselves. Protected by the `products`
 * capability via the source product policy.
 */
final class AdminProductRelationController extends Controller
{
    public function __construct(
        private readonly AttachRelation $attach,
        private readonly DetachRelation $detach,
    ) {}

    public function index(Request $request, Product $product): JsonResponse
    {
        $this->authorize('view', $product);

        $relations = ProductRelation::query()
            ->with(['source:id,sku,slug', 'target:id,sku,slug'])
            ->where('source_product_id', $product->id)
            ->orderBy('priority')->orderBy('id')
            ->get();

        return response()->json([
            'items' => $relations->map(fn (ProductRelation $r) => ProductRelationResource::make($r)->resolve($request))->all(),
        ]);
    }

    public function store(ProductRelationRequest $request, Product $product): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('manageRelations', $product);

        $relation = $this->attach->handle($actor, $product, $request->validated());
        $relation->load(['source:id,sku,slug', 'target:id,sku,slug']);

        return response()->json(ProductRelationResource::make($relation)->resolve($request), 201);
    }

    public function destroy(Request $request, ProductRelation $relation): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $relation->loadMissing('source');
        $this->authorize('manageRelations', $relation->source);

        $this->detach->handle($actor, $relation);

        return response()->json(null, 204);
    }
}
