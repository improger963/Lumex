<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Order\RestockReturnItems;
use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\AuthorizeReturnRequest;
use App\Http\Requests\RecordReturnDispositionsRequest;
use App\Http\Requests\RecordReturnInspectionRequest;
use App\Http\Requests\RecordReturnReceiptRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ReturnRequestResource;
use App\Models\ReturnRequest;
use App\Models\User;
use App\Services\Returns\RefundEngine;
use App\Services\Returns\ReturnEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Administrative RMA console (Backend V7 §32-§43). One endpoint per lifecycle
 * verb — authorize, receipt, inspection, dispositions, complete — each
 * delegating to the SAME ReturnEngine rules the customer surface enforces.
 * Completion of a refund-resolved RMA raises the refund OBLIGATION via
 * RefundEngine (§39); restocking is never implicit (§37) and money execution
 * stays behind the separate `returns.refund` gate.
 */
final class AdminReturnController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly ReturnEngine $returns,
        private readonly RefundEngine $refunds,
        private readonly RestockReturnItems $restock,
    ) {}

    /** GET /admin/returns — filterable RMA directory. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', ReturnRequest::class);

        $query = ReturnRequest::query()
            ->with(['order:id,order_number,user_id', 'items.orderItem:id,order_id,sku,name_hy'])
            ->latest('id');

        if ($status = $request->input('status')) {
            $query->where('status', (string) $status);
        }
        if ($type = $request->input('returnType')) {
            $query->where('return_type', (string) $type);
        }
        if ($order = $request->input('orderId')) {
            $query->where('order_id', (int) $order);
        }
        if ($rma = $request->input('rma')) {
            $query->where('rma_number', 'like', '%'.(string) $rma.'%');
        }

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (ReturnRequest $r) => ReturnRequestResource::make($r, admin: true)->resolve($request),
            )
        );
    }

    /** GET /admin/returns/{return} — full RMA projection with receipts/inspections/dispositions (§36). */
    public function show(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('view', $return);

        $return->load([
            'order:id,order_number,user_id',
            'user:id,name,email',
            'items.orderItem:id,order_id,sku,name_hy,line_total_minor',
            'receipts',
            'inspections',
            'dispositions',
            'statusHistory',
        ]);

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/returns/{return}/authorize — approve/reject with per-item quantities (§35). */
    public function authorizeAction(AuthorizeReturnRequest $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('authorize', $return);

        /** @var User $admin */
        $admin = $request->user();
        $data = $request->validated();

        // Audit F23 — 'approvedQuantities' is `sometimes`: when the key is
        // absent (approve everything) the engine must receive null, not blow up
        // on a direct array read.
        $approvedQty = isset($data['approvedQuantities']) ? array_map(
            static fn ($qty): float => (float) $qty,
            $data['approvedQuantities'],
        ) : null;

        try {
            $return = $this->returns->authorize(
                $return,
                $admin,
                (bool) $data['approved'],
                $data['rejectionReasonCode'] ?? null,
                $approvedQty,
            );
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return could not be authorized.');
        }

        $rejected = $return->status === 'rejected';

        $this->emitCommerce(
            $rejected ? AuditEvent::ReturnRejected : AuditEvent::ReturnAuthorized,
            $rejected ? 'return.rejected' : 'return.authorized',
            [$return->id],
            $admin,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'status' => $return->status,
            ],
            auditMeta: ['rma_number' => $return->rma_number, 'approved' => ! $rejected],
            customerUserId: $return->user_id,
            request: $request,
        );

        $return->load('items.orderItem:id,order_id,sku,name_hy,line_total_minor');

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/returns/{return}/receipt — freeze the physical receipt snapshot (§36). */
    public function receiptAction(RecordReturnReceiptRequest $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('receive', $return);

        /** @var User $employee */
        $employee = $request->user();

        $quantities = array_map(
            static fn ($qty): float => (float) $qty,
            (array) $request->validated('quantities'),
        );

        try {
            $receipt = $this->returns->recordReceipt($return, $employee, $quantities);
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Receipt could not be recorded.');
        }

        $return->refresh();

        $this->emitCommerce(
            AuditEvent::ReturnReceived,
            'return.received',
            [$return->id],
            $employee,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'status' => $return->status,
            ],
            auditMeta: ['rma_number' => $return->rma_number, 'receipt_id' => (string) $receipt->id],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/returns/{return}/inspection — condition + per-item result (§36). */
    public function inspectionAction(RecordReturnInspectionRequest $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('inspect', $return);

        /** @var User $inspector */
        $inspector = $request->user();

        $itemsResult = array_map(static fn (array $item): array => [
            'return_item_id' => (int) $item['returnItemId'],
            'condition' => (string) $item['condition'],
            'result' => (string) $item['result'],
            'notes' => $item['notes'] ?? null,
        ], $request->validated('items'));

        // `overall_notes` is a json column cast to array (§36), while the request
        // contract takes one free-text string. Handing the raw string to the engine
        // would be a TypeError (string is never coerced to array), so the boundary
        // shapes it into the stored projection instead of letting the write 500.
        $overallNotes = $request->filled('overallNotes')
            ? ['summary' => (string) $request->input('overallNotes')]
            : null;

        try {
            $inspection = $this->returns->recordInspection($return, $inspector, $itemsResult, $overallNotes);
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Inspection could not be recorded.');
        }

        $return->refresh();

        $this->emitCommerce(
            AuditEvent::ReturnInspected,
            'return.inspected',
            [$return->id],
            $inspector,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'status' => $return->status,
            ],
            auditMeta: ['rma_number' => $return->rma_number, 'inspection_id' => (string) $inspection->id],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/returns/{return}/dispositions — per-item disposition (§36/§37). */
    public function dispositionsAction(RecordReturnDispositionsRequest $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('decide', $return);

        /** @var User $decider */
        $decider = $request->user();

        $dispositions = array_map(static fn (array $d): array => [
            'return_item_id' => (int) $d['returnItemId'],
            'disposition_type' => (string) $d['dispositionType'],
            'quantity' => (float) $d['quantity'],
            'notes' => $d['notes'] ?? null,
        ], $request->validated('dispositions'));

        try {
            $this->returns->recordDispositions($return, $decider, $dispositions);
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Dispositions could not be recorded.');
        }

        $return->refresh();

        $this->emitCommerce(
            AuditEvent::ReturnDispositioned,
            'return.dispositioned',
            [$return->id],
            $decider,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'count' => count($dispositions),
            ],
            auditMeta: ['rma_number' => $return->rma_number],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /**
     * POST /admin/returns/{return}/restock — V8.3.2 §2. Executes the physical
     * restock of resellable dispositions through InventoryEngine (the only
     * inventory writer) at the ORIGINAL order cost snapshot and enqueues the
     * matching COGS reversal. Never implicit: an explicit authorized call per
     * disposition set, idempotent per disposition row.
     */
    public function restockAction(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('decide', $return);

        /** @var User $admin */
        $admin = $request->user();

        $data = $request->validate([
            'dispositionIds' => ['required', 'array', 'min:1'],
            'dispositionIds.*' => ['integer', 'min:1'],
            'warehouseId' => ['nullable', 'integer', 'exists:warehouses,id'],
        ]);

        try {
            $result = $this->restock->execute(
                $return,
                $admin,
                array_map('intval', $data['dispositionIds']),
                isset($data['warehouseId']) ? (int) $data['warehouseId'] : null,
            );
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return could not be restocked.');
        }

        $this->emitCommerce(
            AuditEvent::ReturnDispositioned,
            'return.restocked',
            [$return->id],
            $admin,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'restocked' => $result['restocked'],
                'cost_minor' => $result['cost_minor'],
            ],
            auditMeta: ['rma_number' => $return->rma_number, 'action' => 'restock'],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'restocked_qty' => $result['restocked'],
            'restock_cost_minor' => $result['cost_minor'],
            'movement_ids' => $result['movements'],
            'return' => ReturnRequestResource::make($return->refresh(), admin: true, detail: true)->resolve($request),
        ]);
    }

    /**
     * POST /admin/returns/{return}/complete — close the RMA (§32). When the
     * customer requested a refund, the obligation is raised here via
     * RefundEngine (§39) — approval/execution remain separate, gated acts.
     *
     * Audit F25 — completion and obligation creation commit in ONE transaction:
     * an RMA can never be closed while its refund obligation is missing. If the
     * obligation fails (e.g. no captured funds) the whole completion rolls back,
     * the RMA stays inspectable and the admin retries honestly — no orphaned
     * closed RMAs, no swallowed failures.
     */
    public function completeAction(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('complete', $return);

        /** @var User $admin */
        $admin = $request->user();

        $refundRequested = $return->resolution_requested === 'refund';
        $amountMinor = $refundRequested ? $this->returns->calculateRefund($return) : 0;

        try {
            $result = DB::transaction(function () use ($return, $admin, $refundRequested, $amountMinor): array {
                $completed = $this->returns->complete($return, $admin);

                $refund = null;
                if ($refundRequested && $amountMinor > 0) {
                    $refund = $this->refunds->createObligation(
                        $completed->order,
                        'customer_return',
                        $amountMinor,
                        [
                            'return_request_id' => $completed->id,
                            'idempotency_key' => 'return:'.$completed->id,
                            'details' => ['rma_number' => $completed->rma_number],
                        ],
                        $admin,
                    );
                }

                return ['return' => $completed, 'refund' => $refund];
            });
        } catch (RuntimeException $e) {
            // F25 — nothing committed: the RMA is unchanged and retryable.
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return could not be completed.');
        }

        $return = $result['return'];
        $refund = $result['refund'];

        if ($refund !== null) {
            $this->emitCommerce(
                AuditEvent::RefundRequested,
                'refund.requested',
                [$refund->id],
                $admin,
                targetType: 'refund',
                targetId: (string) $refund->id,
                hint: [
                    'orderId' => (string) $return->order_id,
                    'rma' => $return->rma_number,
                    'amountMinor' => $refund->amount_minor,
                    'status' => $refund->status,
                ],
                auditMeta: ['rma_number' => $return->rma_number, 'source' => 'customer_return'],
                customerUserId: $return->user_id,
                request: $request,
            );
        }

        $this->emitCommerce(
            AuditEvent::ReturnCompleted,
            'return.completed',
            [$return->id],
            $admin,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: [
                'orderId' => (string) $return->order_id,
                'rma' => $return->rma_number,
                'status' => 'completed',
            ],
            auditMeta: ['rma_number' => $return->rma_number],
            customerUserId: $return->user_id,
            request: $request,
        );

        $return->load(['items.orderItem:id,order_id,sku,name_hy,line_total_minor', 'receipts', 'inspections', 'dispositions']);

        return response()->json([
            'return' => ReturnRequestResource::make($return, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/returns/{return}/cancel — staff cancellation with a reason (§35). */
    public function cancel(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('cancel', $return);

        /** @var User $admin */
        $admin = $request->user();

        try {
            $return = $this->returns->cancel($return, $admin, (string) $request->input('reason', 'cancelled_by_staff'));
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return could not be cancelled.');
        }

        $this->emitCommerce(
            AuditEvent::ReturnCancelled,
            'return.cancelled',
            [$return->id],
            $admin,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: ['orderId' => (string) $return->order_id, 'rma' => $return->rma_number, 'status' => 'cancelled'],
            auditMeta: ['rma_number' => $return->rma_number],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'return' => ReturnRequestResource::make($return)->resolve($request),
        ]);
    }
}
