<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\PriceHistoryQueryRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PriceHistoryResource;
use App\Models\PriceHistory;
use Illuminate\Http\JsonResponse;

/**
 * Price-history ledger reads (Backend V5 §25 / §29).
 *
 * Append-only and written exclusively by the engine and the price actions, so this
 * is a read surface under `pricingHistory` — reconciliation and audit, never edit.
 */
final class AdminPriceHistoryController extends Controller
{
    public function index(PriceHistoryQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', PriceHistory::class);

        $query = PriceHistory::query()->with(['product:id,sku', 'variant:id,sku', 'priceList:id,code', 'actor:id,name']);

        $type = $request->input('sellableType');
        $id = $request->input('sellableId');
        if (is_string($type) && in_array($type, ['product', 'variant'], true) && $id !== null && $id !== '') {
            $query->forSellable($type, (int) $id);
        }
        if (($productId = $request->input('productId')) !== null && $productId !== '') {
            $query->where('product_id', (int) $productId);
        }
        if (($source = $request->input('source')) !== null && $source !== '') {
            $query->where('source', $source);
        }
        if (($from = $request->input('from')) !== null && $from !== '') {
            $query->where('created_at', '>=', $from);
        }
        if (($to = $request->input('to')) !== null && $to !== '') {
            $query->where('created_at', '<=', $to);
        }

        if ($request->input('sort') === 'oldest') {
            $query->orderBy('created_at')->orderBy('id');
        } else {
            $query->orderByDesc('created_at')->orderByDesc('id');
        }

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (PriceHistory $h) => PriceHistoryResource::make($h)->resolve($request),
        ));
    }
}
