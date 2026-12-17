<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\ExecuteRefundRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\RefundResource;
use App\Models\Order;
use App\Models\Refund;
use App\Models\User;
use App\Services\Returns\RefundEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Administrative refund console (Backend V7 §38-§40). A refund is an OBLIGATION:
 * approval moves it to pending_execution and creates no money; execution is an
 * explicit, audited settlement written to the append-only ledger. Money verbs
 * sit behind the admin-only `returns.refund` grant (route + policy); viewing
 * stays with `payments`. Amounts are always snapshot-derived (§38).
 */
final class AdminRefundController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly RefundEngine $refunds,
    ) {}

    /** GET /admin/refunds — filterable refund directory. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Refund::class);

        $query = Refund::query()->with('order:id,order_number,user_id');

        if ($status = $request->input('status')) {
            $query->where('status', (string) $status);
        }
        if ($source = $request->input('source')) {
            $query->where('source', (string) $source);
        }
        if ($order = $request->input('orderId')) {
            $query->where('order_id', (int) $order);
        }

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->latest('id')->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (Refund $refund) => RefundResource::make($refund, admin: true)->resolve($request),
            )
        );
    }

    /** GET /admin/refunds/{refund} — obligation with its item allocations (§38). */
    public function show(Request $request, Refund $refund): JsonResponse
    {
        $this->authorize('view', $refund);

        $refund->load([
            'order:id,order_number,user_id',
            'intent:id,status,collected_minor,refunded_minor',
            'allocations.orderItem:id,order_id,sku,name_hy',
        ]);

        return response()->json([
            'refund' => RefundResource::make($refund, admin: true, detail: true)->resolve($request),
        ]);
    }

    /**
     * POST /admin/refunds — create a refund obligation manually (correction,
     * overcollection, failed-delivery resolution) (§39). Money never moves here;
     * the route sits behind `returns.refund` alongside the other money verbs.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'orderId' => ['required', 'integer', 'min:1'],
            'source' => ['required', 'string', 'in:'.implode(',', RefundEngine::SOURCES)],
            'amountMinor' => ['required', 'integer', 'min:1'],
            'returnRequestId' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);

        /** @var User $admin */
        $admin = $request->user();
        $order = Order::query()->findOrFail((int) $data['orderId']);

        try {
            $refund = $this->refunds->createObligation(
                $order,
                (string) $data['source'],
                (int) $data['amountMinor'],
                [
                    'return_request_id' => $data['returnRequestId'] ?? null,
                    'details' => ['created_via' => 'admin_console'],
                ],
                $admin,
            );
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Refund obligation could not be created.');
        }

        $this->emitCommerce(
            AuditEvent::RefundRequested,
            'refund.requested',
            [$refund->id],
            $admin,
            targetType: 'refund',
            targetId: (string) $refund->id,
            hint: [
                'orderId' => (string) $order->id,
                'source' => $refund->source,
                'amountMinor' => $refund->amount_minor,
                'status' => $refund->status,
            ],
            auditMeta: ['order_id' => (string) $order->id, 'source' => $refund->source],
            customerUserId: $order->user_id,
            request: $request,
        );

        return response()->json([
            'refund' => RefundResource::make($refund, admin: true)->resolve($request),
        ], 201);
    }

    /** POST /admin/refunds/{refund}/approve — obligation → pending_execution (§39). */
    public function approve(Request $request, Refund $refund): JsonResponse
    {
        $this->authorize('approve', $refund);

        /** @var User $admin */
        $admin = $request->user();

        try {
            $refund = $this->refunds->approveRefund($refund, $admin);
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Refund could not be approved.');
        }

        $this->emitCommerce(
            AuditEvent::RefundApproved,
            'refund.approved',
            [$refund->id],
            $admin,
            targetType: 'refund',
            targetId: (string) $refund->id,
            hint: [
                'orderId' => (string) $refund->order_id,
                'amountMinor' => $refund->amount_minor,
                'status' => $refund->status,
            ],
            auditMeta: ['refund_id' => (string) $refund->id, 'source' => $refund->source],
            customerUserId: $refund->order?->user_id,
            request: $request,
        );

        return response()->json([
            'refund' => RefundResource::make($refund, admin: true)->resolve($request),
        ]);
    }

    /**
     * POST /admin/refunds/{refund}/execute — explicit settlement (§40). The
     * ledger entry written inside RefundEngine is the authoritative record; the
     * obligation alone is never proof. Manual cash/bank and provider refunds
     * share this gate — execution is always an explicit admin act.
     */
    public function executeAction(ExecuteRefundRequest $request, Refund $refund): JsonResponse
    {
        $this->authorize('execute', $refund);

        /** @var User $admin */
        $admin = $request->user();

        $result = $this->refunds->executeRefund(
            $refund,
            $admin,
            (string) $request->validated('executionMethod'),
        );

        $refund->refresh();

        if (! ($result['success'] ?? false)) {
            $this->emitCommerce(
                AuditEvent::RefundFailed,
                'refund.failed',
                [$refund->id],
                $admin,
                targetType: 'refund',
                targetId: (string) $refund->id,
                hint: [
                    'orderId' => (string) $refund->order_id,
                    'amountMinor' => $refund->amount_minor,
                    'status' => $refund->status,
                    'error' => $result['error'] ?? null,
                ],
                auditMeta: ['refund_id' => (string) $refund->id, 'error' => (string) ($result['error'] ?? '')],
                customerUserId: $refund->order?->user_id,
                request: $request,
            );

            throw new ApiException(422, strtoupper((string) ($result['error'] ?? 'execution_failed')), 'Refund execution failed.');
        }

        $this->emitCommerce(
            AuditEvent::RefundExecuted,
            'refund.executed',
            [$refund->id],
            $admin,
            targetType: 'refund',
            targetId: (string) $refund->id,
            hint: [
                'orderId' => (string) $refund->order_id,
                'amountMinor' => $refund->amount_minor,
                'executionMethod' => $refund->execution_method,
                'status' => $refund->status,
            ],
            auditMeta: ['refund_id' => (string) $refund->id, 'execution_method' => (string) $refund->execution_method],
            customerUserId: $refund->order?->user_id,
            request: $request,
        );

        return response()->json([
            'refund' => RefundResource::make($refund, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** POST /admin/refunds/{refund}/cancel — only before execution (§39). */
    public function cancel(Request $request, Refund $refund): JsonResponse
    {
        $this->authorize('cancel', $refund);

        /** @var User $admin */
        $admin = $request->user();

        try {
            $refund = $this->refunds->cancelRefund($refund, $admin, (string) $request->input('reason', 'cancelled'));
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Refund could not be cancelled.');
        }

        $this->emitCommerce(
            AuditEvent::RefundCancelled,
            'refund.cancelled',
            [$refund->id],
            $admin,
            targetType: 'refund',
            targetId: (string) $refund->id,
            hint: ['orderId' => (string) $refund->order_id, 'status' => 'cancelled'],
            auditMeta: ['refund_id' => (string) $refund->id],
            customerUserId: $refund->order?->user_id,
            request: $request,
        );

        return response()->json([
            'refund' => RefundResource::make($refund, admin: true)->resolve($request),
        ]);
    }
}
