<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\DeleteVolumeTier;
use App\Actions\Pricing\UpsertVolumeTier;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpsertVolumeTierRequest;
use App\Http\Resources\VolumeTierResource;
use App\Models\User;
use App\Models\VolumePriceTier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Volume-tier administration (Backend V5 §11 / §29).
 *
 * Tiers are children of a price list and ride the `priceLists` capability. The
 * Action enforces the non-overlapping-ladder rule per scope group; the controller
 * only authorises and lists. Listing is scoped to one list via `priceListId`.
 */
final class AdminVolumeTierController extends Controller
{
    public function __construct(
        private readonly UpsertVolumeTier $upsert,
        private readonly DeleteVolumeTier $delete,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', VolumePriceTier::class);

        $query = VolumePriceTier::query()->with('priceList:id,code,name');

        if (($listId = $request->input('priceListId')) !== null && $listId !== '') {
            $query->where('price_list_id', (int) $listId);
        }

        $rows = $query->orderBy('price_list_id')->orderBy('min_qty')->get();

        return response()->json([
            'items' => $rows->map(fn (VolumePriceTier $t) => VolumeTierResource::make($t)->resolve($request))->all(),
        ]);
    }

    public function store(UpsertVolumeTierRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', VolumePriceTier::class);

        $result = $this->upsert->handle($actor, $request->payload());

        return response()->json([
            'tier' => VolumeTierResource::make($result['tier'])->resolve($request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertVolumeTierRequest $request, VolumePriceTier $tier): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $tier);

        $result = $this->upsert->handle($actor, $request->payload(), $tier);

        return response()->json([
            'tier' => VolumeTierResource::make($result['tier'])->resolve($request),
            'created' => (bool) $result['created'],
        ]);
    }

    public function destroy(Request $request, VolumePriceTier $tier): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $tier);

        $this->delete->handle($actor, $tier, $request->input('expectedVersion'));

        return response()->json(['deleted' => true]);
    }
}
