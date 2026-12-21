<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\UpsertAttribute;
use App\Actions\Catalog\UpsertAttributeOption;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\AttributeOptionRequest;
use App\Http\Requests\AttributeRequest;
use App\Http\Resources\AttributeDefinitionResource;
use App\Http\Resources\AttributeOptionResource;
use App\Models\AttributeDefinition;
use App\Models\AttributeOption;
use App\Models\ProductAttributeValue;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Dynamic attribute administration (V3 §09 / §10 / §15).
 *
 * Attributes carry a machine `code`, a type and a localized label; values are
 * stored in typed columns (never a blob) by AttributeValueResolver when a product
 * is saved (§09). Options are the accepted values for select/multi-select types.
 * There is no dedicated attribute policy — attribute management falls under the
 * `products` capability, enforced by the route permission middleware. Deleting an
 * attribute or option that products still reference is refused (§09) so the typed
 * value columns can never be orphaned.
 */
final class AdminAttributeController extends Controller
{
    public function __construct(
        private readonly UpsertAttribute $upsert,
        private readonly UpsertAttributeOption $upsertOption,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate(['categoryId' => ['sometimes', 'required', 'integer', 'exists:categories,id']]);
        $categoryId = $data['categoryId'] ?? null;
        $items = AttributeDefinition::query()
            ->when($categoryId !== null, fn ($query) => $query
                ->whereHas('categories', fn ($categories) => $categories->where('categories.id', $categoryId))
                ->with(['categories' => fn ($categories) => $categories->where('categories.id', $categoryId)]))
            ->with(['translations', 'options.translations'])
            ->withCount('categories')
            ->orderBy('sort_order')->orderBy('code')
            ->get();

        return response()->json([
            'items' => $items->map(fn (AttributeDefinition $a) => AttributeDefinitionResource::make($a)->resolve($request))->all(),
        ]);
    }

    public function show(Request $request, AttributeDefinition $attribute): JsonResponse
    {
        $attribute->load('options.translations')->loadCount('categories');

        return response()->json(AttributeDefinitionResource::make($attribute)->resolve($request));
    }

    public function store(AttributeRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $attribute = $this->upsert->handle($actor, null, $request->validated());
        $attribute->load('options.translations');

        return response()->json(AttributeDefinitionResource::make($attribute)->resolve($request), 201);
    }

    public function update(AttributeRequest $request, AttributeDefinition $attribute): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $updated = $this->upsert->handle($actor, $attribute, $request->validated());
        $updated->load('options.translations');

        return response()->json(AttributeDefinitionResource::make($updated)->resolve($request));
    }

    public function destroy(Request $request, AttributeDefinition $attribute): JsonResponse
    {
        $inUse = ProductAttributeValue::query()->where('attribute_definition_id', $attribute->id)->exists()
            || $attribute->categories()->exists();
        if ($inUse) {
            throw new ApiException(409, 'ATTRIBUTE_IN_USE', __('catalog.errors.ATTRIBUTE_IN_USE'));
        }

        DB::transaction(fn () => $attribute->delete());

        return response()->json(null, 204);
    }

    /* ---------------------------------------------------------------------
     |  Options (§09) — nested under an attribute
     | ------------------------------------------------------------------ */

    public function indexOptions(Request $request, AttributeDefinition $attribute): JsonResponse
    {
        $options = $attribute->options()->orderBy('sort_order')->get();

        return response()->json([
            'items' => $options->map(fn (AttributeOption $o) => AttributeOptionResource::make($o)->resolve($request))->all(),
        ]);
    }

    public function storeOption(AttributeOptionRequest $request, AttributeDefinition $attribute): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $option = $this->upsertOption->handle($actor, $attribute, null, $request->validated());
        $option->load('translations');

        return response()->json(AttributeOptionResource::make($option)->resolve($request), 201);
    }

    public function updateOption(AttributeOptionRequest $request, AttributeDefinition $attribute, AttributeOption $option): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $updated = $this->upsertOption->handle($actor, $attribute, $option, $request->validated());
        $updated->load('translations');

        return response()->json(AttributeOptionResource::make($updated)->resolve($request));
    }

    public function destroyOption(Request $request, AttributeDefinition $attribute, AttributeOption $option): JsonResponse
    {
        if (ProductAttributeValue::query()->where('value_option_id', $option->id)->exists()) {
            throw new ApiException(409, 'ATTRIBUTE_IN_USE', __('catalog.errors.ATTRIBUTE_IN_USE'));
        }

        $option->delete();

        return response()->json(null, 204);
    }
}
