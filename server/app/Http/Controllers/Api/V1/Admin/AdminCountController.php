<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\ApproveInventoryCount;
use App\Actions\Inventory\CancelInventoryCount;
use App\Actions\Inventory\CreateInventoryCount;
use App\Actions\Inventory\RecordCountLines;
use App\Actions\Inventory\SubmitInventoryCount;
use App\Enums\CountStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\CreateInventoryCountRequest;
use App\Http\Requests\RecordCountLinesRequest;
use App\Http\Requests\TransitionRequest;
use App\Http\Resources\InventoryCountResource;
use App\Http\Resources\PaginatedResource;
use App\Models\InventoryCount;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Inventory count sessions (V4 §13 / §22). Create → record lines → submit →
 * approve (or cancel); approval is the only step that writes adjustment
 * movements, and it re-reads live balances inside the action so a stale sheet
 * can never overwrite newer stock. No generic status endpoint exists.
 */
final class AdminCountController extends Controller
{
    private const LIST_RELATIONS = [
        'warehouse:id,name', 'counter:id,name', 'approver:id,name',
        'items.product.translations', 'items.variant:id,product_id,sku',
    ];

    public function __construct(
        private readonly CreateInventoryCount $create,
        private readonly RecordCountLines $record,
        private readonly SubmitInventoryCount $submit,
        private readonly ApproveInventoryCount $approve,
        private readonly CancelInventoryCount $cancel,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryCount::class);

        $query = InventoryCount::query()->with(self::LIST_RELATIONS);

        if (($status = $request->input('status')) !== null && $status !== '') {
            $data = $request->validate(['status' => ['string', Rule::in(array_column(CountStatus::cases(), 'value'))]]);
            $query->where('status', $data['status']);
        }
        if (($warehouseId = $request->input('warehouseId')) !== null && $warehouseId !== '') {
            $query->where('warehouse_id', (int) $warehouseId);
        }
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (InventoryCount $c) => InventoryCountResource::make($c)->resolve($request),
        ));
    }

    public function show(Request $request, InventoryCount $count): JsonResponse
    {
        $this->authorize('view', $count);
        $count->load(self::LIST_RELATIONS);

        return response()->json(InventoryCountResource::make($count)->resolve($request));
    }

    public function store(CreateInventoryCountRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', InventoryCount::class);

        $result = $this->create->handle($actor, $request->validated());
        $result['count']->load(self::LIST_RELATIONS);

        return response()->json(InventoryCountResource::make($result['count'])->resolve($request), 201);
    }

    /** POST /admin/inventory/counts/{count}/lines — record/re-record while open. */
    public function lines(RecordCountLinesRequest $request, InventoryCount $count): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('record', $count);

        $result = $this->record->handle($actor, $count, $request->validated()['lines']);

        return response()->json(
            InventoryCountResource::make($result['count']->load(self::LIST_RELATIONS))->resolve($request)
            + ['updatedLines' => (int) $result['updated']],
        );
    }

    public function submit(TransitionRequest $request, InventoryCount $count): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('submit', $count);

        $data = $request->validated();
        $result = $this->submit->handle($actor, $count, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(InventoryCountResource::make($result['count'])->resolve($request));
    }

    /** POST .../approve — posts variance adjustments; returns their count (§13). */
    public function approve(TransitionRequest $request, InventoryCount $count): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('approve', $count);

        $data = $request->validated();
        $result = $this->approve->handle($actor, $count, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(
            InventoryCountResource::make($result['count'])->resolve($request)
            + ['adjustmentsPosted' => $result['adjustments']],
        );
    }

    public function cancel(TransitionRequest $request, InventoryCount $count): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('cancel', $count);

        $data = $request->validated();
        $result = $this->cancel->handle(
            $actor,
            $count,
            $data['reason'] ?? null,
            isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null,
        );

        return response()->json(InventoryCountResource::make($result['count'])->resolve($request));
    }
}
