<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\CreateReturnRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ReturnRequestResource;
use App\Models\Order;
use App\Models\ReturnRequest;
use App\Models\User;
use App\Services\Returns\RefundEngine;
use App\Services\Returns\ReturnEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Customer return self-service (Backend V7 §32-§35). A shopper sees only their
 * OWN orders' return surface: eligibility, request creation and cancellation
 * before receipt. Refund amounts are obligations computed from immutable order
 * snapshots — never quoted as guaranteed payouts (§38/§39).
 */
final class AccountReturnController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly ReturnEngine $returns,
        private readonly RefundEngine $refunds,
    ) {}

    /** GET /account/orders/{order}/return-eligibility — window + refundable (§32/§38). */
    public function eligibility(Request $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        $eligibility = $this->returns->checkEligibility($order);

        return response()->json([
            'eligible' => $eligibility['eligible'],
            'reason' => $eligibility['reason'],
            'returnWindowDays' => $this->returns->returnWindowDays(),
            'refundableMinor' => $this->refunds->getRefundableAmount($order),
        ]);
    }

    /** POST /account/orders/{order}/returns — create an RMA request (§34). */
    public function store(CreateReturnRequest $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        /** @var User $user */
        $user = $request->user();
        $data = $request->validated();

        try {
            $returnRequest = $this->returns->createRequest(
                $order,
                (string) $data['returnType'],
                (string) $data['reasonCode'],
                array_map(fn (array $item): array => [
                    'order_item_id' => (int) $item['orderItemId'],
                    'requested_qty' => (float) $item['requestedQty'],
                ], $data['items']),
                [
                    'description' => $data['description'] ?? null,
                    'resolution_requested' => $data['resolutionRequested'] ?? null,
                    'contact_name' => $data['contactName'] ?? $user->name,
                    'contact_phone' => $data['contactPhone'] ?? null,
                    'contact_email' => $data['contactEmail'] ?? $user->email,
                ],
            );
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return request could not be created.');
        }

        $this->emitCommerce(
            AuditEvent::ReturnRequested,
            'return.requested',
            [$returnRequest->id],
            $user,
            targetType: 'return_request',
            targetId: (string) $returnRequest->id,
            hint: ['orderId' => (string) $order->id, 'rma' => $returnRequest->rma_number, 'status' => $returnRequest->status],
            auditMeta: ['order_id' => (string) $order->id, 'rma_number' => $returnRequest->rma_number, 'return_type' => $returnRequest->return_type],
            customerUserId: $order->user_id,
            request: $request,
        );

        $returnRequest->load(['items.orderItem:id,order_id,sku,name_hy,line_total_minor']);

        return response()->json([
            'return' => ReturnRequestResource::make($returnRequest, detail: true)->resolve($request),
        ], 201);
    }

    /** GET /account/returns — the shopper's own RMA history (§34). */
    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $query = ReturnRequest::query()
            ->where('user_id', $user->id)
            ->with(['order:id,user_id,order_number', 'items.orderItem:id,order_id,sku,name_hy,line_total_minor'])
            ->latest('id');

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (ReturnRequest $r) => ReturnRequestResource::make($r, detail: true)->resolve($request),
            )
        );
    }

    /** GET /account/returns/{return} — one owned RMA, full projection (§34). */
    public function show(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('view', $return);
        $return->load(['order:id,user_id,order_number', 'items.orderItem:id,order_id,sku,name_hy,line_total_minor']);

        return response()->json([
            'return' => ReturnRequestResource::make($return, detail: true)->resolve($request),
        ]);
    }

    /** POST /account/returns/{return}/cancel — cancel before receipt (§35). */
    public function cancel(Request $request, ReturnRequest $return): JsonResponse
    {
        $this->authorize('cancel', $return);

        /** @var User $user */
        $user = $request->user();

        try {
            $return = $this->returns->cancel($return, $user, (string) $request->input('reason', 'cancelled_by_customer'));
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Return request could not be cancelled.');
        }

        $this->emitCommerce(
            AuditEvent::ReturnCancelled,
            'return.cancelled',
            [$return->id],
            $user,
            targetType: 'return_request',
            targetId: (string) $return->id,
            hint: ['orderId' => (string) $return->order_id, 'rma' => $return->rma_number, 'status' => 'cancelled'],
            auditMeta: ['rma_number' => $return->rma_number, 'reason' => 'cancelled_by_customer'],
            customerUserId: $return->user_id,
            request: $request,
        );

        return response()->json([
            'return' => ReturnRequestResource::make($return)->resolve($request),
        ]);
    }
}
