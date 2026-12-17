<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\AllocateSupplierAdvance;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Models\GrniBalance;
use App\Models\SupplierAdvance;
use App\Models\SupplierCredit;
use App\Models\SupplierPayable;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * V8.2.3 §18 / §19 / §23 — Supplier account statements, GRNI balances,
 * advances and reconciliation. All operations are read-only except the
 * explicit allocation endpoint.
 */
final class AdminSupplierLedgerController extends Controller
{
    /**
     * GET /admin/finance/supplier-statement/{supplierId}
     * §18 — supplier account statement.
     */
    public function statement(Request $request, int $supplierId): JsonResponse
    {
        $this->authorize('viewAny', SupplierPayable::class);

        $from = $request->input('from') ? Carbon::parse($request->input('from')) : null;
        $to = $request->input('to') ? Carbon::parse($request->input('to')) : null;

        /** @var User $actor */
        $actor = $request->user();

        $payables = SupplierPayable::query()
            ->where('supplier_id', $supplierId)
            ->when($from, fn ($q) => $q->whereHas('invoice', fn ($i) => $i->whereDate('invoice_date', '>=', $from)))
            ->when($to, fn ($q) => $q->whereHas('invoice', fn ($i) => $i->whereDate('invoice_date', '<=', $to)))
            ->with(['invoice:id,invoice_number,invoice_date,total_minor'])
            ->orderBy('id')
            ->get();

        $grni = GrniBalance::query()
            ->where('supplier_id', $supplierId)
            ->where('status', '!=', 'cancelled')
            ->get();

        $advance = SupplierAdvance::query()->where('supplier_id', $supplierId)->first();
        $credits = SupplierCredit::query()->where('supplier_id', $supplierId)
            ->where('status', '!=', 'cancelled')->get();

        $totalPayable = $payables->sum('obligated_minor');
        $totalSettled = $payables->sum('settled_minor');
        $outstandingPayables = $payables->sum(fn (SupplierPayable $p) => $p->outstandingMinor());
        $outstandingGrni = $grni->sum(fn (GrniBalance $g) => $g->outstandingMinor());
        $availableAdvance = $advance?->availableMinor() ?? 0;
        $availableCredits = $credits->sum(fn (SupplierCredit $c) => $c->availableMinor());

        return response()->json([
            'supplierId' => (string) $supplierId,
            'from' => $from?->toDateString(),
            'to' => $to?->toDateString(),
            'payables' => [
                'totalObligatedMinor' => (int) $totalPayable,
                'totalSettledMinor' => (int) $totalSettled,
                'outstandingMinor' => (int) $outstandingPayables,
            ],
            'grni' => [
                'outstandingMinor' => (int) $outstandingGrni,
                'balances' => $grni->map(fn (GrniBalance $g): array => [
                    'receiptId' => (string) $g->goods_receipt_id,
                    'receivedMinor' => (int) $g->received_minor,
                    'invoicedMinor' => (int) $g->invoiced_minor,
                    'returnedMinor' => (int) $g->returned_minor,
                    'outstandingMinor' => $g->outstandingMinor(),
                    'status' => $g->status?->value,
                ])->all(),
            ],
            'advances' => $advance ? [
                'advancedMinor' => (int) $advance->advanced_minor,
                'allocatedMinor' => (int) $advance->allocated_minor,
                'availableMinor' => $advance->availableMinor(),
                'status' => $advance->status,
            ] : null,
            'credits' => $credits->map(fn (SupplierCredit $c): array => [
                'id' => (string) $c->id,
                'creditNumber' => $c->credit_number,
                'amountMinor' => (int) $c->amount_minor,
                'allocatedMinor' => (int) $c->allocated_minor,
                'availableMinor' => $c->availableMinor(),
                'status' => $c->status?->value,
            ])->all(),
            'totalAvailableMinor' => (int) ($availableAdvance + $availableCredits),
        ]);
    }

    /**
     * GET /admin/finance/supplier-grni
     * §06 / §19 — GRNI balance list (reconciliation view).
     */
    public function grni(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierPayable::class);

        $query = GrniBalance::query()->with(['supplier:id,name', 'receipt:id,receipt_number']);
        if (($supplierId = $request->input('supplierId')) !== null && $supplierId !== '') {
            $query->where('supplier_id', (int) $supplierId);
        }
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if ($request->boolean('outstanding')) {
            $query->whereRaw('received_minor > invoiced_minor + returned_minor');
        }
        $query->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (GrniBalance $g): array => [
                'id' => (string) $g->id,
                'goodsReceiptId' => (string) $g->goods_receipt_id,
                'receiptNumber' => $g->receipt?->receipt_number,
                'purchaseOrderId' => (string) $g->purchase_order_id,
                'supplierId' => (string) $g->supplier_id,
                'supplierName' => $g->supplier?->name,
                'currency' => $g->currency,
                'receivedMinor' => (int) $g->received_minor,
                'invoicedMinor' => (int) $g->invoiced_minor,
                'returnedMinor' => (int) $g->returned_minor,
                'outstandingMinor' => $g->outstandingMinor(),
                'status' => $g->status?->value,
            ],
        ));
    }

    /**
     * POST /admin/finance/supplier-advances/allocate
     * §14 — allocate supplier advance against a payable.
     */
    public function allocateAdvance(
        Request $request,
        AllocateSupplierAdvance $action,
    ): JsonResponse {
        $this->authorize('viewAny', SupplierPayable::class);

        $input = $request->validate([
            'supplierId' => 'required|integer|exists:suppliers,id',
            'payableId' => 'required|integer|exists:supplier_payables,id',
            'amountMinor' => 'required|integer|min:1',
        ]);

        /** @var User $actor */
        $actor = $request->user();
        $action->handle($actor, (int) $input['supplierId'], (int) $input['payableId'], (int) $input['amountMinor']);

        return response()->json(['allocated_minor' => (int) $input['amountMinor']], 200);
    }
}
