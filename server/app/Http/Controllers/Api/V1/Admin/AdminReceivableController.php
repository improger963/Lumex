<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\ReceivableStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerReceivableResource;
use App\Http\Resources\PaginatedResource;
use App\Models\CustomerReceivable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer receivables console (Backend V8.2 §05 / §33). Read-only visibility into
 * the recognised customer obligations and their settlement state. Receivables move
 * only through authoritative domain operations (fulfilment recognition, advance
 * allocation) — there is no mutation verb here, by design (§34 / §35).
 */
final class AdminReceivableController extends Controller
{
    /** GET /admin/finance/receivables */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerReceivable::class);

        $query = CustomerReceivable::query();
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($customerId = $request->input('customerId')) !== null && $customerId !== '') {
            $query->where('customer_id', (int) $customerId);
        }
        if ($request->boolean('outstanding')) {
            $query->where('status', '!=', ReceivableStatus::Settled->value);
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where('order_number', 'like', $like);
        }
        $query->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (CustomerReceivable $r) => CustomerReceivableResource::make($r)->resolve($request),
        ));
    }

    /** GET /admin/finance/receivables/{receivable} */
    public function show(Request $request, CustomerReceivable $receivable): JsonResponse
    {
        $this->authorize('view', $receivable);

        return response()->json(CustomerReceivableResource::make($receivable, detail: true)->resolve($request));
    }
}
