<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\ReserveStock;
use App\Actions\Inventory\SettleReservation;
use App\Enums\ReservationStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\ReserveStockRequest;
use App\Http\Resources\InventoryReservationResource;
use App\Http\Resources\PaginatedResource;
use App\Models\InventoryReservation;
use App\Models\User;
use App\Models\Warehouse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Reservation oversight (V4 §11 / §22). Admins list holds and may create manual
 * ones (pickup/hold-back) or settle them (release / consume). Expiration itself
 * is the scheduled job's domain; settle endpoints refuse already-terminal rows
 * inside SettleReservation, and replays return the stored outcome.
 */
final class AdminReservationController extends Controller
{
    public function __construct(
        private readonly ReserveStock $reserve,
        private readonly SettleReservation $settle,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryReservation::class);

        $query = InventoryReservation::query()
            ->with(['warehouse:id,name', 'product:id,sku', 'product.translations', 'variant:id,product_id,sku', 'holder:id,name']);

        if (($warehouseId = $request->input('warehouseId')) !== null && $warehouseId !== '') {
            $query->where('warehouse_id', (int) $warehouseId);
        }
        if (($status = $request->input('status')) !== null && $status !== '') {
            $data = $request->validate(['status' => ['string', Rule::in(array_column(ReservationStatus::cases(), 'value'))]]);
            $query->where('status', $data['status']);
        } elseif ($request->input('activeOnly') !== null && filter_var($request->input('activeOnly'), FILTER_VALIDATE_BOOLEAN)) {
            $query->active();
        }
        if (($sellableType = $request->input('sellableType')) !== null && in_array($sellableType, ['product', 'variant'], true)) {
            $query->where('sellable_type', $sellableType);
            if (($sellableId = $request->input('sellableId')) !== null && $sellableId !== '') {
                $query->where('sellable_id', (int) $sellableId);
            }
        }
        match ((string) $request->input('sort', 'newest')) {
            'expiring' => $query->where('status', ReservationStatus::Active->value)
                ->orderBy('expires_at')->orderBy('id'),
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (InventoryReservation $r) => InventoryReservationResource::make($r)->resolve($request),
        ));
    }

    /** POST /admin/inventory/reservations — manual hold (201, or 200 on replay). */
    public function store(ReserveStockRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', InventoryReservation::class);

        $data = $request->validated();
        $warehouse = Warehouse::query()->findOrFail((int) $data['warehouseId']);

        $result = $this->reserve->handle(
            $actor,
            $warehouse,
            (string) $data['sellableType'],
            (int) $data['sellableId'],
            $data,
        );

        return response()->json([
            'reservation' => InventoryReservationResource::make($result['reservation'])->resolve($request),
            'replayed' => (bool) $result['replayed'],
        ], $result['replayed'] ? 200 : 201);
    }

    /**
     * POST /admin/inventory/reservations/{reservation}/settle
     * body: { to: released|consumed, idempotencyKey? }.
     */
    public function settle(Request $request, InventoryReservation $reservation): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $data = $request->validate([
            'to' => ['required', 'string', Rule::in(['released', 'consumed'])],
            'idempotencyKey' => ['sometimes', 'nullable', 'string', 'max:128'],
        ]);

        // Settlement legality (active → released|consumed) is enforced inside
        // SettleReservation; the policy answers only the capability question.
        $this->authorize('settle', $reservation);

        $result = $this->settle->handle($actor, $reservation, $data['to'], $data['idempotencyKey'] ?? null);

        return response()->json([
            'reservation' => InventoryReservationResource::make($result['reservation'])->resolve($request),
            'replayed' => (bool) $result['replayed'],
        ]);
    }
}
