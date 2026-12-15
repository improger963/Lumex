<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\UpsertSupplierProduct;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpsertSupplierProductRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierProductResource;
use App\Models\PurchaseOrderItem;
use App\Models\SupplierProduct;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Supplier↔product catalog mappings (V4 §15 / §23). Upsert-only write surface —
 * one mapping per (supplier, sellable), uniqueness re-checked inside the action.
 * Negotiated purchase prices are confidential and rendered per products.costPrice
 * inside SupplierProductResource (§24), so list rows are safe for planners.
 */
final class AdminSupplierProductController extends Controller
{
    public function __construct(private readonly UpsertSupplierProduct $upsert) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierProduct::class);

        $query = SupplierProduct::query()
            ->with(['supplier:id,name', 'product:id,sku', 'product.translations', 'variant:id,product_id,sku']);

        if (($supplierId = $request->input('supplierId')) !== null && $supplierId !== '') {
            $query->where('supplier_id', (int) $supplierId);
        }
        if (($productId = $request->input('productId')) !== null && $productId !== '') {
            $query->where('product_id', (int) $productId);
        }
        if ($request->input('preferredOnly') !== null && filter_var($request->input('preferredOnly'), FILTER_VALIDATE_BOOLEAN)) {
            $query->where('is_preferred', true);
        }
        if ($request->input('activeOnly') !== null && filter_var($request->input('activeOnly'), FILTER_VALIDATE_BOOLEAN)) {
            $query->where('is_active', true);
        }
        match ((string) $request->input('sort', 'supplier')) {
            'lead_time' => $query->orderBy('lead_time_days')->orderBy('id'),
            'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
            default => $query->orderBy('supplier_id')->orderBy('sellable_type')->orderBy('sellable_id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (SupplierProduct $sp) => SupplierProductResource::make($sp)->resolve($request),
        ));
    }

    /** POST /admin/supplier-products — create or update by (supplier, sellable). */
    public function store(UpsertSupplierProductRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', SupplierProduct::class);

        $result = $this->upsert->handle($actor, $request->validated());

        return response()->json(
            SupplierProductResource::make($result['mapping'])->resolve($request),
            $result['created'] ? 201 : 200,
        );
    }

    public function update(UpsertSupplierProductRequest $request, SupplierProduct $supplierProduct): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $supplierProduct);

        $result = $this->upsert->handle($actor, $request->validated(), $supplierProduct);

        return response()->json(SupplierProductResource::make($result['mapping'])->resolve($request));
    }

    /**
     * DELETE — only un-linked mappings may drop; anything referenced by PO lines
     * stays (history rule §14 applies transitively), so we deactivate instead.
     */
    public function destroy(Request $request, SupplierProduct $supplierProduct): JsonResponse
    {
        $this->authorize('delete', $supplierProduct);

        if (PurchaseOrderItem::query()->where('supplier_product_id', $supplierProduct->id)->exists()) {
            $supplierProduct->forceFill(['is_active' => false])->save();

            return response()->json(['deactivated' => true, 'reason' => 'referenced_by_purchases']);
        }

        $supplierProduct->delete();

        return response()->json(null, 204);
    }
}
