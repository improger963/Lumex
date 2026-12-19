<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\ManageBrandLifecycle;
use App\Actions\Catalog\UpsertBrand;
use App\Http\Controllers\Controller;
use App\Http\Requests\BrandLifecycleRequest;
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
 *
 * BUG-001: the directory is the operator's only way to see WHY a slug is taken, so
 * the admin index must answer every row the uniqueness contract can clash with —
 * live, unpublished/inactive and soft-deleted (archived) brands alike — and a
 * soft-deleted brand must be restorable instead of staying an invisible ghost that
 * reserves its slug forever.
 */
final class AdminBrandController extends Controller
{
    public function __construct(
        private readonly UpsertBrand $upsert,
        private readonly ManageBrandLifecycle $lifecycle,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Brand::class);

        $archived = filter_var($request->input('archived', false), FILTER_VALIDATE_BOOLEAN);

        // Default answers every NON-archived row (unpublished and inactive included,
        // which the public published() scope hides); `archived` switches to the
        // soft-deleted set, because those rows still reserve their UNIQUE slug and the
        // operator must be able to see/restore them to resolve a conflict (BUG-001).
        $items = Brand::query()
            ->when($archived, fn ($q) => $q->onlyTrashed(), fn ($q) => $q->whereNull('deleted_at'))
            ->withCount('products')
            ->orderBy('sort_order')->orderBy('name')
            ->get();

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

    /**
     * POST /admin/catalog/brands/{brand}/restore — bring an archived brand back.
     *
     * Resolved withTrashed() because route binding hides soft-deleted rows; that is
     * exactly the population this endpoint exists for.
     */
    public function restore(Request $request, int $brand): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $model = Brand::withTrashed()->findOrFail($brand);
        $this->authorize('update', $model);

        $restored = $this->upsert->restore($actor, $model);
        $restored->loadCount('products');

        return response()->json(BrandResource::make($restored, true)->resolve($request));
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

    /**
     * POST /admin/catalog/brands/{brand}/lifecycle — explicit state transition.
     *
     * Resolved withTrashed() so an archived brand can be inspected/redirected by the
     * operator; ManageBrandLifecycle still refuses visibility ops on a trashed row.
     */
    public function lifecycle(BrandLifecycleRequest $request, int $brand): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $model = Brand::withTrashed()->findOrFail($brand);

        $action = $request->validated()['action'];
        $this->authorize($action === 'archive' ? 'archive' : ($action === 'publish' || $action === 'unpublish' ? 'publish' : 'update'), $model);

        $updated = $this->lifecycle->handle($actor, $model, $action, $request->validated()['expectedVersion'] ?? null);
        $updated->loadCount('products');

        return response()->json(BrandResource::make($updated, true)->resolve($request));
    }

    /**
     * POST /admin/catalog/brands/{brand}/purge — permanent deletion of an UNUSED brand.
     *
     * Guarded by the forceDelete policy and blocked inside the action when products
     * (live or archived) still reference it, so no merchandise is ever orphaned.
     */
    public function purge(Request $request, int $brand): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $model = Brand::withTrashed()->findOrFail($brand);
        $this->authorize('forceDelete', $model);

        $this->lifecycle->purge($actor, $model);

        return response()->json(null, 204);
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
