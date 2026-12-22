<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\MovementType;
use App\Http\Controllers\Controller;
use App\Http\Resources\InventoryMovementResource;
use App\Http\Resources\PaginatedResource;
use App\Models\InventoryMovement;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * Movement ledger browsing (V4 §10 / §22). Read-only by construction: the ledger
 * is append-only and every corrective write goes through a business action that
 * posts a compensating row. Cost columns on movements are confidential and are
 * rendered (or not) inside InventoryMovementResource via products.costPrice.
 */
final class AdminInventoryMovementController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryMovement::class);

        $query = InventoryMovement::query()
            ->with(['warehouse:id,name', 'product:id,sku', 'product.translations', 'variant:id,product_id,sku', 'actor:id,name']);

        if (($warehouseId = $request->input('warehouseId')) !== null && $warehouseId !== '') {
            $query->where('warehouse_id', (int) $warehouseId);
        }
        if (($productId = $request->input('productId')) !== null && $productId !== '') {
            // Product-scoped history for the product editor's stock tab; the
            // mirrored product_id column covers variant movements of the product.
            $query->where('product_id', (int) $productId);
        }
        if (($type = $request->input('type')) !== null && $type !== '') {
            $validated = $request->validate(['type' => ['string', Rule::in(array_column(MovementType::cases(), 'value'))]]);
            $query->where('type', $validated['type']);
        }
        if (($sellableType = $request->input('sellableType')) !== null && in_array($sellableType, ['product', 'variant'], true)) {
            $query->where('sellable_type', $sellableType);
            if (($sellableId = $request->input('sellableId')) !== null && $sellableId !== '') {
                $query->where('sellable_id', (int) $sellableId);
            }
        }
        $this->applyDateWindow($query, $request);
        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (InventoryMovement $m) => InventoryMovementResource::make($m)->resolve($request),
        ));
    }

    /** created_at window: from / to (ISO dates, inclusive of `to` day). */
    private function applyDateWindow(Builder $query, Request $request): void
    {
        $data = $request->validate([
            'from' => ['sometimes', 'nullable', 'date'],
            'to' => ['sometimes', 'nullable', 'date'],
        ]);
        if (isset($data['from'])) {
            $query->where('created_at', '>=', Carbon::parse($data['from'])->startOfDay());
        }
        if (isset($data['to'])) {
            $query->where('created_at', '<=', Carbon::parse($data['to'])->endOfDay());
        }
    }
}
