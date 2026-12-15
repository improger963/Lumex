<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\CancelSupplierReturn;
use App\Actions\Procurement\IssueSupplierReturn;
use App\Enums\SupplierReturnStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\IssueSupplierReturnRequest;
use App\Http\Requests\TransitionRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierReturnResource;
use App\Models\SupplierReturn;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Supplier return surface (V4 §18 / §23). Inventory-side only: issuing creates
 * authorized stock issue movements (guarded against exceeding eligible received
 * and on-hand quantities inside the action) and cancellation reverses them.
 * No refunds, payments, or accounting entries are produced here — financial
 * settlement is explicitly a later phase.
 */
final class AdminSupplierReturnController extends Controller
{
    private const RELATIONS = [
        'supplier:id,name', 'warehouse:id,name', 'issuer:id,name', 'receipt:id,receipt_number',
        'items.receiptItem.purchaseOrderItem.product.translations',
        'items.receiptItem.purchaseOrderItem.variant:id,product_id,sku',
    ];

    public function __construct(
        private readonly IssueSupplierReturn $issue,
        private readonly CancelSupplierReturn $cancel,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierReturn::class);

        $query = SupplierReturn::query()->with(self::RELATIONS);

        foreach (['supplierId' => 'supplier_id', 'warehouseId' => 'warehouse_id', 'goodsReceiptId' => 'goods_receipt_id'] as $param => $column) {
            if (($value = $request->input($param)) !== null && $value !== '') {
                $query->where($column, (int) $value);
            }
        }
        if (($status = $request->input('status')) !== null && $status !== '') {
            $data = $request->validate(['status' => ['string', Rule::in(array_column(SupplierReturnStatus::cases(), 'value'))]]);
            $query->where('status', $data['status']);
        }
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (SupplierReturn $r) => SupplierReturnResource::make($r)->resolve($request),
        ));
    }

    public function show(Request $request, SupplierReturn $supplierReturn): JsonResponse
    {
        $this->authorize('view', $supplierReturn);
        $supplierReturn->load(self::RELATIONS);

        return response()->json(SupplierReturnResource::make($supplierReturn)->resolve($request));
    }

    /** POST /admin/supplier-returns (201; idempotent replay answers 200). */
    public function store(IssueSupplierReturnRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', SupplierReturn::class);

        $result = $this->issue->handle($actor, $request->validated());
        $result['supplierReturn']->load(self::RELATIONS);

        return response()->json(
            SupplierReturnResource::make($result['supplierReturn'])->resolve($request)
            + ['replayed' => (bool) ($result['replayed'] ?? false)],
            ($result['replayed'] ?? false) ? 200 : 201,
        );
    }

    public function cancel(TransitionRequest $request, SupplierReturn $supplierReturn): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('cancel', $supplierReturn);

        $data = $request->validated();
        $result = $this->cancel->handle($actor, $supplierReturn, $data['reason'] ?? null);
        $result['supplierReturn']->load(self::RELATIONS);

        return response()->json(SupplierReturnResource::make($result['supplierReturn'])->resolve($request));
    }
}
