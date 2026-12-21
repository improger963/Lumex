<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\ConfirmSupplierPayment;
use App\Enums\SupplierPaymentStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierPaymentResource;
use App\Models\SupplierPayment;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * V8.2.3 §23 — Supplier payment admin API.
 */
final class AdminSupplierPaymentController extends Controller
{
    /** GET /admin/finance/supplier-payments */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierPayment::class);

        $query = SupplierPayment::query()->with('supplier');
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($supplierId = $request->input('supplierId')) !== null && $supplierId !== '') {
            $query->where('supplier_id', (int) $supplierId);
        }
        $query->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (SupplierPayment $p) => SupplierPaymentResource::make($p)->resolve($request),
        ));
    }

    /** GET /admin/finance/supplier-payments/{payment} */
    public function show(Request $request, SupplierPayment $payment): JsonResponse
    {
        $this->authorize('view', $payment);
        $payment->load(['allocations', 'supplier']);

        return response()->json(SupplierPaymentResource::make($payment, detail: true)->resolve($request));
    }

    /** POST /admin/finance/supplier-payments */
    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', SupplierPayment::class);

        $input = $request->validate([
            'supplierId' => 'required|integer|exists:suppliers,id',
            'amountMinor' => 'required|integer|min:1',
            'currency' => 'nullable|string|size:3',
            'methodCode' => 'required|string|in:bank_transfer,cash,check',
            'settlementAccountId' => 'nullable|integer|exists:financial_accounts,id',
            'reference' => 'nullable|string|max:180',
            'supportingDocument' => 'nullable|string|max:500',
            'paymentDate' => 'nullable|date',
            'notes' => 'nullable|string|max:2000',
            'idempotencyKey' => 'nullable|string|max:255',
            'allocations' => 'nullable|array|max:50',
            'allocations.*.payableId' => 'required_with:allocations|integer|exists:supplier_payables,id',
            'allocations.*.amountMinor' => 'required_with:allocations|integer|min:1',
        ]);

        /** @var User $actor */
        $actor = $request->user();

        $payment = DB::transaction(fn () => SupplierPayment::query()->create([
            'payment_number' => DocumentNumbers::next('SP', 'supplier_payments', 'payment_number'),
            'supplier_id' => (int) $input['supplierId'],
            'currency' => $input['currency'] ?? 'AMD',
            'amount_minor' => (int) $input['amountMinor'],
            'method_code' => $input['methodCode'],
            'settlement_account_id' => $input['settlementAccountId'] ?? null,
            'reference' => $input['reference'] ?? null,
            'supporting_document' => $input['supportingDocument'] ?? null,
            'payment_date' => $input['paymentDate'] ?? now()->toDateString(),
            'status' => SupplierPaymentStatus::Pending,
            'notes' => $input['notes'] ?? null,
            'idempotency_key' => $input['idempotencyKey'] ?? null,
            'version' => 1,
        ]));

        return response()->json(
            SupplierPaymentResource::make($payment->load('allocations'), detail: true)->resolve($request),
            201,
        );
    }

    /** POST /admin/finance/supplier-payments/{payment}/confirm */
    public function confirm(
        Request $request,
        SupplierPayment $payment,
        ConfirmSupplierPayment $action,
    ): JsonResponse {
        $this->authorize('confirm', $payment);

        $input = $request->validate([
            'allocations' => 'nullable|array|max:50',
            'allocations.*.payableId' => 'required_with:allocations|integer|exists:supplier_payables,id',
            'allocations.*.amountMinor' => 'required_with:allocations|integer|min:1',
        ]);

        /** @var User $actor */
        $actor = $request->user();
        $result = $action->handle($actor, $payment, $input);

        return response()->json(SupplierPaymentResource::make($result->load('allocations'), detail: true)->resolve($request));
    }
}
