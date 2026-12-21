<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\CancelGoodsReceipt;
use App\Http\Controllers\Controller;
use App\Http\Requests\TransitionRequest;
use App\Http\Resources\GoodsReceiptResource;
use App\Http\Resources\PaginatedResource;
use App\Models\GoodsReceipt;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Goods receipt browsing and cancellation (V4 §17 / §23). Creation lives under
 * the PO endpoint; this controller lists receipts network-wide (the receiving
 * dock's feed) and cancels them — cancellation reverses accepted stock through
 * compensating movements and is gated by purchases.manage in the policy.
 */
final class AdminGoodsReceiptController extends Controller
{
    private const RELATIONS = [
        'warehouse:id,name', 'receiver:id,name', 'purchaseOrder:id,po_number,supplier_id',
        'purchaseOrder.supplier:id,name',
        'items.purchaseOrderItem.product.translations', 'items.purchaseOrderItem.variant:id,product_id,sku',
    ];

    public function __construct(private readonly CancelGoodsReceipt $cancel) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', GoodsReceipt::class);

        $query = GoodsReceipt::query()->with(self::RELATIONS);

        if (($warehouseId = $request->input('warehouseId')) !== null && $warehouseId !== '') {
            $query->where('warehouse_id', (int) $warehouseId);
        }
        if (($purchaseOrderId = $request->input('purchaseOrderId')) !== null && $purchaseOrderId !== '') {
            $query->where('purchase_order_id', (int) $purchaseOrderId);
        }
        if (($productId = $request->input('productId')) !== null && $productId !== '') {
            // Per-product receipt history: a receipt counts when one of its lines
            // belongs to the product — the purchase-order line carries the
            // product, so variant lines of that product match as well.
            $query->whereHas('items.purchaseOrderItem',
                fn ($q) => $q->where('product_id', (int) $productId));
        }
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('received_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (GoodsReceipt $r) => GoodsReceiptResource::make($r)->resolve($request),
        ));
    }

    public function show(Request $request, GoodsReceipt $goodsReceipt): JsonResponse
    {
        $this->authorize('view', $goodsReceipt);
        $goodsReceipt->load(self::RELATIONS);

        return response()->json(GoodsReceiptResource::make($goodsReceipt)->resolve($request));
    }

    /** POST /admin/goods-receipts/{goodsReceipt}/cancel — reverses accepted stock. */
    public function cancel(TransitionRequest $request, GoodsReceipt $goodsReceipt): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('cancel', $goodsReceipt);

        $data = $request->validated();
        $result = $this->cancel->handle($actor, $goodsReceipt, $data['reason'] ?? null);
        $result['receipt']->load(self::RELATIONS);

        return response()->json(GoodsReceiptResource::make($result['receipt'])->resolve($request));
    }
}
