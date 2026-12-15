<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\UpsertBrand;
use App\Http\Controllers\Controller;
use App\Http\Requests\BrandRequest;
use App\Http\Resources\BrandResource;
use App\Models\Brand;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Brand administration (V3 §06 / §15).
 *
 * The brand `name` is a manufacturer proper noun and is never localized; only the
 * description is. Country and website are stored exactly as verified by an
 * operator — the API never invents them (§06). UpsertBrand refuses a duplicate
 * of an existing brand name so the directory stays clean (§06). Deleting a brand
 * still referenced by products is protected by the policy + FK, so we archive by
 * toggling isActive/isPublished rather than hard-dropping merchandise links.
 */
final class AdminBrandController extends Controller
{
    public function __construct(private readonly UpsertBrand $upsert) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Brand::class);

        $items = Brand::query()->withCount('products')->orderBy('sort_order')->orderBy('name')->get();

        return response()->json([
            'items' => $items->map(fn (Brand $b) => BrandResource::make($b, true)->resolve($request))->all(),
        ]);
    }

    public function show(Request $request, Brand $brand): JsonResponse
    {
        $this->authorize('view', $brand);
        $brand->loadCount('products');

        return response()->json(BrandResource::make($brand, true)->resolve($request));
    }

    public function store(BrandRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Brand::class);

        $brand = $this->upsert->handle($actor, null, $request->validated());

        return response()->json(BrandResource::make($brand, true)->resolve($request), 201);
    }

    public function update(BrandRequest $request, Brand $brand): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $brand);

        $updated = $this->upsert->handle($actor, $brand, $request->validated());

        return response()->json(BrandResource::make($updated, true)->resolve($request));
    }

    public function destroy(Request $request, Brand $brand): JsonResponse
    {
        $this->authorize('delete', $brand);

        // Never orphan products: refuse when the brand is still referenced.
        if ($brand->products()->exists()) {
            $brand->forceFill(['is_active' => false, 'is_published' => false])->save();

            return response()->json(['deactivated' => true, 'reason' => 'referenced_by_products']);
        }

        $brand->delete();

        return response()->json(null, 204);
    }
}
