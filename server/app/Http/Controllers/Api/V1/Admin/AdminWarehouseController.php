<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\DeleteWarehouse;
use App\Actions\Inventory\UpsertWarehouse;
use App\Http\Controllers\Controller;
use App\Http\Requests\WarehouseRequest;
use App\Http\Resources\WarehouseResource;
use App\Models\User;
use App\Models\Warehouse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Warehouse administration (V4 §12 / §22). Thin surface: validation lives in
 * WarehouseRequest, all state change (including the single-default invariant and
 * optimistic locking) inside UpsertWarehouse / DeleteWarehouse. DELETE falls
 * back to deactivation when the warehouse still carries history — the same
 * "archive instead of drop" contract the V3 brand endpoint established.
 */
final class AdminWarehouseController extends Controller
{
    public function __construct(
        private readonly UpsertWarehouse $upsert,
        private readonly DeleteWarehouse $delete,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Warehouse::class);

        $query = Warehouse::query();
        if ($request->filled('active')) {
            $query->where('is_active', filter_var($request->input('active'), FILTER_VALIDATE_BOOLEAN));
        }
        if ($request->filled('q')) {
            $like = '%'.addcslashes(trim((string) $request->input('q')), '%_\\').'%';
            $query->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('code', 'like', $like));
        }
        match ((string) $request->input('sort', 'name')) {
            'newest' => $query->orderByDesc('created_at'),
            'status' => $query->orderBy('is_active')->orderBy('name'),
            default => $query->orderBy('name'),
        };

        $items = $query->orderBy('id')->get();

        return response()->json([
            'items' => $items->map(fn (Warehouse $w) => WarehouseResource::make($w)->resolve($request))->all(),
        ]);
    }

    public function store(WarehouseRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Warehouse::class);

        $warehouse = $this->upsert->handle($actor, null, $request->payload());

        return response()->json(WarehouseResource::make($warehouse)->resolve($request), 201);
    }

    public function show(Request $request, Warehouse $warehouse): JsonResponse
    {
        $this->authorize('view', $warehouse);
        $warehouse->loadCount(['balances' => fn ($q) => $q->whereRaw('on_hand_qty <> 0')]);

        return response()->json(
            WarehouseResource::make($warehouse)->resolve($request)
            + ['activeBalanceCount' => (int) $warehouse->balances_count],
        );
    }

    public function update(WarehouseRequest $request, Warehouse $warehouse): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $warehouse);

        $updated = $this->upsert->handle($actor, $warehouse, $request->payload());

        return response()->json(WarehouseResource::make($updated)->resolve($request));
    }

    /** Hard delete only when empty; otherwise the action deactivates (§12). */
    public function destroy(Request $request, Warehouse $warehouse): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $warehouse);

        $result = $this->delete->handle($actor, $warehouse);

        if (! $result['deleted']) {
            return response()->json(['deactivated' => true, 'reason' => 'has_inventory_history']);
        }

        return response()->json(null, 204);
    }
}
