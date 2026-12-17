<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierPayableResource;
use App\Models\SupplierPayable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * V8.2.3 §23 — Supplier payables console (read-only).
 */
final class AdminSupplierPayableController extends Controller
{
    /** GET /admin/finance/supplier-payables */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierPayable::class);

        $query = SupplierPayable::query()->with('supplier');
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($supplierId = $request->input('supplierId')) !== null && $supplierId !== '') {
            $query->where('supplier_id', (int) $supplierId);
        }
        if ($request->boolean('outstanding')) {
            $query->where('status', '!=', 'settled');
        }
        if ($request->boolean('overdue')) {
            $query->whereDate('due_date', '<', now()->toDateString())
                ->where('status', '!=', 'settled');
        }
        $query->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (SupplierPayable $p) => SupplierPayableResource::make($p)->resolve($request),
        ));
    }

    /** GET /admin/finance/supplier-payables/{payable} */
    public function show(Request $request, SupplierPayable $payable): JsonResponse
    {
        $this->authorize('view', $payable);
        $payable->load(['allocations', 'supplier']);

        return response()->json(SupplierPayableResource::make($payable, detail: true)->resolve($request));
    }
}
