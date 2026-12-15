<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\AttachCategoryAttributes;
use App\Actions\Catalog\DeleteCategory;
use App\Actions\Catalog\ReorderCategories;
use App\Actions\Catalog\UpsertCategory;
use App\Http\Controllers\Controller;
use App\Http\Requests\AttachCategoryAttributesRequest;
use App\Http\Requests\CategoryRequest;
use App\Http\Requests\ReorderCategoriesRequest;
use App\Http\Resources\AttributeDefinitionResource;
use App\Http\Resources\CategoryResource;
use App\Models\Category;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Category administration (V3 §05 / §10 / §15).
 *
 * Hierarchical CRUD with the Action enforcing depth, circular-parent and
 * unsafe-deletion rules (§05). Deleting a populated category reassigns its
 * products to a chosen survivor or refuses (§05). Reorder and the per-category
 * technical attribute bindings (§10) are separate endpoints so the merchandising
 * UI can adjust ordering and specs without rewriting the whole node.
 */
final class AdminCategoryController extends Controller
{
    public function __construct(
        private readonly UpsertCategory $upsert,
        private readonly DeleteCategory $delete,
        private readonly ReorderCategories $reorder,
        private readonly AttachCategoryAttributes $attach,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Category::class);

        $items = Category::query()
            ->withCount('products')
            ->orderBy('depth')->orderBy('sort_order')->orderBy('id')
            ->get();

        return response()->json([
            'items' => $items->map(fn (Category $c) => CategoryResource::make($c, true)->resolve($request))->all(),
        ]);
    }

    public function show(Request $request, Category $category): JsonResponse
    {
        $this->authorize('view', $category);
        $category->load('attributes')->loadCount('products');

        return response()->json(CategoryResource::make($category, true)->resolve($request));
    }

    public function store(CategoryRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Category::class);

        $category = $this->upsert->handle($actor, null, $request->validated());

        return response()->json(CategoryResource::make($category, true)->resolve($request), 201);
    }

    public function update(CategoryRequest $request, Category $category): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $category);

        $updated = $this->upsert->handle($actor, $category, $request->validated());

        return response()->json(CategoryResource::make($updated, true)->resolve($request));
    }

    /**
     * DELETE /admin/catalog/categories/{category}?reassignTo={id}. A category that
     * still holds products refuses unless a valid reassignment target is given,
     * and the reassignment never silently drops merchandise (§05).
     */
    public function destroy(Request $request, Category $category): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $category);

        $data = $request->validate([
            'reassignTo' => ['nullable', 'integer', 'exists:categories,id'],
        ]);

        $this->delete->handle($actor, $category, isset($data['reassignTo']) ? (int) $data['reassignTo'] : null);

        return response()->json(null, 204);
    }

    /** PUT /admin/catalog/categories/reorder — ordered sibling ids under a parent. */
    public function reorder(ReorderCategoriesRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', Category::class);

        $this->reorder->handle($actor, $request->input('parentId') !== null ? (int) $request->input('parentId') : null, array_map('intval', $request->input('orderedIds', [])));

        return response()->json(['ok' => true]);
    }

    /**
     * PUT /admin/catalog/categories/{category}/attributes — full sync of the
     * category's technical attribute bindings (§10).
     */
    public function syncAttributes(AttachCategoryAttributesRequest $request, Category $category): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $category);

        $this->attach->handle($actor, $category, $request->validated()['attributes']);
        $category->load('attributes');

        return response()->json([
            'items' => $category->attributes
                ->map(fn ($a) => AttributeDefinitionResource::make($a)->resolve($request))
                ->all(),
        ]);
    }
}
