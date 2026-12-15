<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\DeleteSupplier;
use App\Actions\Procurement\UpsertSupplier;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpsertSupplierRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierResource;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Supplier directory administration (V4 §14 / §23). UpsertSupplier owns the
 * contact list replacement semantics; DELETE refuses when purchase history or
 * product mappings exist (archive via PATCH isActive=false instead). Cost terms
 * never appear in list projections beyond what products.costPrice allows.
 */
final class AdminSupplierController extends Controller
{
    public function __construct(
        private readonly UpsertSupplier $upsert,
        private readonly DeleteSupplier $delete,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Supplier::class);

        $query = Supplier::query()->with('contacts');

        if ($request->input('activeOnly') !== null && filter_var($request->input('activeOnly'), FILTER_VALIDATE_BOOLEAN)) {
            $query->active();
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('code', 'like', $like));
        }
        match ((string) $request->input('sort', 'name')) {
            'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
            default => $query->orderBy('name')->orderBy('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (Supplier $s) => SupplierResource::make($s)->resolve($request),
        ));
    }

    public function show(Request $request, Supplier $supplier): JsonResponse
    {
        $this->authorize('view', $supplier);
        $supplier->load('contacts');

        return response()->json(SupplierResource::make($supplier)->resolve($request));
    }

    public function store(UpsertSupplierRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Supplier::class);

        $result = $this->upsert->handle($actor, null, $request->validated());

        return response()->json(SupplierResource::make($result['supplier'])->resolve($request), 201);
    }

    public function update(UpsertSupplierRequest $request, Supplier $supplier): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $supplier);

        $result = $this->upsert->handle($actor, $supplier, $request->validated());

        return response()->json(SupplierResource::make($result['supplier'])->resolve($request));
    }

    /** 409 SUPPLIER_HAS_HISTORY / SUPPLIER_HAS_PRODUCTS come from the action. */
    public function destroy(Request $request, Supplier $supplier): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $supplier);

        $this->delete->handle($actor, $supplier);

        return response()->json(null, 204);
    }
}
