<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\ApprovePurchaseOrder;
use App\Actions\Procurement\CancelPurchaseOrder;
use App\Actions\Procurement\ClosePurchaseOrder;
use App\Actions\Procurement\CreatePurchaseOrder;
use App\Actions\Procurement\MarkPurchaseOrderOrdered;
use App\Actions\Procurement\PostGoodsReceipt;
use App\Actions\Procurement\SubmitPurchaseOrder;
use App\Actions\Procurement\UpdatePurchaseOrder;
use App\Enums\PurchaseOrderStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\ApprovePurchaseOrderRequest;
use App\Http\Requests\CreatePurchaseOrderRequest;
use App\Http\Requests\PostGoodsReceiptRequest;
use App\Http\Requests\TransitionRequest;
use App\Http\Requests\UpdatePurchaseOrderRequest;
use App\Http\Resources\GoodsReceiptResource;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PurchaseOrderResource;
use App\Models\GoodsReceipt;
use App\Models\PurchaseOrder;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Purchase order lifecycle (V4 §16 / §23). Drafting (create/update/submit) is
 * buyer work; approval, post-approval cancellation, and closing require
 * `purchases.manage` — enforced here through the policy, mirrored by route
 * capability middleware. Receipts nest under the PO because they are posted
 * against its line set; each transition is its own endpoint, never a status PATCH.
 */
final class AdminPurchaseOrderController extends Controller
{
    private const RELATIONS = [
        'supplier:id,name', 'warehouse:id,name', 'approver:id,name',
        'items.product.translations', 'items.variant:id,product_id,sku', 'items.supplierProduct',
    ];

    public function __construct(
        private readonly CreatePurchaseOrder $create,
        private readonly UpdatePurchaseOrder $update,
        private readonly SubmitPurchaseOrder $submit,
        private readonly ApprovePurchaseOrder $approve,
        private readonly MarkPurchaseOrderOrdered $markOrdered,
        private readonly CancelPurchaseOrder $cancel,
        private readonly ClosePurchaseOrder $close,
        private readonly PostGoodsReceipt $postReceipt,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', PurchaseOrder::class);

        $query = PurchaseOrder::query()->with(self::RELATIONS);

        if (($status = $request->input('status')) !== null && $status !== '') {
            $data = $request->validate(['status' => ['string', Rule::in(array_column(PurchaseOrderStatus::cases(), 'value'))]]);
            $query->where('status', $data['status']);
        }
        foreach (['supplierId' => 'supplier_id', 'warehouseId' => 'warehouse_id'] as $param => $column) {
            if (($value = $request->input($param)) !== null && $value !== '') {
                $query->where($column, (int) $value);
            }
        }
        // Open = awaiting receipt, the buyer's default working list.
        if ($request->input('openOnly') !== null && filter_var($request->input('openOnly'), FILTER_VALIDATE_BOOLEAN)) {
            $query->whereIn('status', [
                PurchaseOrderStatus::Approved->value,
                PurchaseOrderStatus::Ordered->value,
                PurchaseOrderStatus::PartiallyReceived->value,
            ]);
        }
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'expected' => $query->orderBy('expected_date')->orderBy('id'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (PurchaseOrder $o) => PurchaseOrderResource::make($o)->resolve($request),
        ));
    }

    public function show(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        $this->authorize('view', $purchaseOrder);
        $purchaseOrder->load(self::RELATIONS + ['receipts']);

        return response()->json(PurchaseOrderResource::make($purchaseOrder)->resolve($request));
    }

    public function store(CreatePurchaseOrderRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', PurchaseOrder::class);

        $result = $this->create->handle($actor, $request->validated());
        $result['order']->load(self::RELATIONS);

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request), 201);
    }

    /** Draft line-set replacement (UpdatePurchaseOrder refuses non-draft). */
    public function update(UpdatePurchaseOrderRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $purchaseOrder);

        $result = $this->update->handle($actor, $purchaseOrder, $request->validated());

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    public function submit(TransitionRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('submit', $purchaseOrder);

        $data = $request->validated();
        $result = $this->submit->handle($actor, $purchaseOrder, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    public function approve(ApprovePurchaseOrderRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('approve', $purchaseOrder);

        $data = $request->validated();
        $result = $this->approve->handle($actor, $purchaseOrder, $data, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    public function order(TransitionRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('order', $purchaseOrder);

        $data = $request->validated();
        $result = $this->markOrdered->handle($actor, $purchaseOrder, $data, isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null);

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    public function cancel(TransitionRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('cancel', $purchaseOrder);

        $data = $request->validated();
        $result = $this->cancel->handle(
            $actor,
            $purchaseOrder,
            $data['reason'] ?? null,
            isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null,
        );

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    public function close(TransitionRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('close', $purchaseOrder);

        $data = $request->validated();
        $result = $this->close->handle(
            $actor,
            $purchaseOrder,
            $data['reason'] ?? null,
            isset($data['expectedVersion']) ? (int) $data['expectedVersion'] : null,
        );

        return response()->json(PurchaseOrderResource::make($result['order'])->resolve($request));
    }

    /**
     * POST /admin/purchase-orders/{purchaseOrder}/receipts (V4 §17).
     * First successful post answers 201; an idempotent replay answers 200.
     */
    public function receipt(PostGoodsReceiptRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('receive', $purchaseOrder);

        $result = $this->postReceipt->handle($actor, $purchaseOrder, $request->payload());
        $receipt = $result['receipt']->load(['warehouse:id,name', 'receiver:id,name', 'items.purchaseOrderItem.product.translations', 'items.purchaseOrderItem.variant:id,product_id,sku']);

        return response()->json(
            GoodsReceiptResource::make($receipt)->resolve($request) + ['replayed' => (bool) ($result['replayed'] ?? false)],
            ($result['replayed'] ?? false) ? 200 : 201,
        );
    }

    /** GET /admin/purchase-orders/{purchaseOrder}/receipts — full receipt history. */
    public function receipts(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        $this->authorize('view', $purchaseOrder);

        $items = $purchaseOrder->receipts()
            ->with(['warehouse:id,name', 'receiver:id,name', 'items.purchaseOrderItem.product.translations', 'items.purchaseOrderItem.variant:id,product_id,sku'])
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'items' => $items->map(fn (GoodsReceipt $r) => GoodsReceiptResource::make($r)->resolve($request))->all(),
        ]);
    }
}
