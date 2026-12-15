<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\ApproveTransfer;
use App\Actions\Inventory\CancelTransfer;
use App\Actions\Inventory\CreateTransfer;
use App\Actions\Inventory\DispatchTransfer;
use App\Actions\Inventory\ReceiveTransfer;
use App\Enums\TransferStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\CreateTransferRequest;
use App\Http\Requests\DispatchTransferRequest;
use App\Http\Requests\ReceiveTransferRequest;
use App\Http\Requests\TransitionRequest;
use App\Http\Resources\InventoryTransferResource;
use App\Http\Resources\PaginatedResource;
use App\Models\InventoryTransfer;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Warehouse transfer lifecycle (V4 §12 / §22). One endpoint per transition —
 * approve, dispatch, receive, cancel — each delegating to its Action; there is
 * deliberately no generic status field. Dispatch carries the cost-carrying
 * movement (§12 avg-cost snapshot inside DispatchTransfer), receive supports
 * partial quantities, and post-dispatch cancel writes compensating movements.
 */
final class AdminTransferController extends Controller
{
    private const LIST_RELATIONS = [
        'fromWarehouse:id,name', 'toWarehouse:id,name',
        'items.product.translations', 'items.variant:id,product_id,sku',
    ];

    public function __construct(
        private readonly CreateTransfer $create,
        private readonly ApproveTransfer $approve,
        private readonly DispatchTransfer $dispatch,
        private readonly ReceiveTransfer $receive,
        private readonly CancelTransfer $cancel,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryTransfer::class);

        $query = InventoryTransfer::query()->with(self::LIST_RELATIONS);

        if (($status = $request->input('status')) !== null && $status !== '') {
            $data = $request->validate(['status' => ['string', Rule::in(array_column(TransferStatus::cases(), 'value'))]]);
            $query->where('status', $data['status']);
        }
        foreach (['fromWarehouseId' => 'from_warehouse_id', 'toWarehouseId' => 'to_warehouse_id'] as $param => $column) {
            if (($value = $request->input($param)) !== null && $value !== '') {
                $query->where($column, (int) $value);
            }
        }
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (InventoryTransfer $t) => InventoryTransferResource::make($t)->resolve($request),
        ));
    }

    public function show(Request $request, InventoryTransfer $transfer): JsonResponse
    {
        $this->authorize('view', $transfer);
        $transfer->load(self::LIST_RELATIONS);

        return response()->json(InventoryTransferResource::make($transfer)->resolve($request));
    }

    public function store(CreateTransferRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', InventoryTransfer::class);

        $result = $this->create->handle($actor, $request->validated());
        $result['transfer']->load(self::LIST_RELATIONS);

        return response()->json(InventoryTransferResource::make($result['transfer'])->resolve($request), 201);
    }

    public function approve(TransitionRequest $request, InventoryTransfer $transfer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('approve', $transfer);

        $data = $request->validated();
        $result = $this->approve->handle($actor, $transfer, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(InventoryTransferResource::make($result['transfer'])->resolve($request));
    }

    public function dispatch(DispatchTransferRequest $request, InventoryTransfer $transfer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('dispatch', $transfer);

        $result = $this->dispatch->handle($actor, $transfer, $request->payload());

        return response()->json(InventoryTransferResource::make($result['transfer'])->resolve($request));
    }

    public function receive(ReceiveTransferRequest $request, InventoryTransfer $transfer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('receive', $transfer);

        $result = $this->receive->handle($actor, $transfer, $request->payload());

        return response()->json(InventoryTransferResource::make($result['transfer'])->resolve($request));
    }

    public function cancel(TransitionRequest $request, InventoryTransfer $transfer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('cancel', $transfer);

        $data = $request->validated();
        $result = $this->cancel->handle(
            $actor,
            $transfer,
            $data['reason'] ?? null,
            isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null,
        );

        return response()->json(InventoryTransferResource::make($result['transfer'])->resolve($request));
    }
}
