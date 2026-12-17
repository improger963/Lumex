<?php

namespace App\Http\Resources;

use App\Models\Refund;
use App\Models\ReturnRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Customer return request (RMA) projection (V7 §32-§43). The customer
 * projection carries the RMA lifecycle state and their own contact data only;
 * staff detail adds per-item quantities, receipts/inspections/dispositions and
 * the linked refund obligation (§38). Photos are returned as stored references,
 * never as private URLs.
 *
 * @mixin ReturnRequest
 */
final class ReturnRequestResource extends JsonResource
{
    public function __construct(
        ReturnRequest $resource,
        private readonly bool $admin = false,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var ReturnRequest $r */
        $r = $this->resource;

        $payload = [
            'id' => (string) $r->id,
            'uuid' => $r->uuid,
            'rmaNumber' => $r->rma_number,
            'orderId' => (string) $r->order_id,
            'orderNumber' => $r->order?->order_number,
            'status' => $r->status,
            'returnType' => $r->return_type,
            'reasonCode' => $r->reason_code,
            'description' => $r->description,
            'resolutionRequested' => $r->resolution_requested,
            'contactName' => $r->contact_name,
            'contactPhone' => $r->contact_phone,
            'contactEmail' => $r->contact_email,
            'rejectionReasonCode' => $r->rejection_reason_code,
            'approvedAt' => $r->approved_at?->toIso8601String(),
            'completedAt' => $r->completed_at?->toIso8601String(),
            'createdAt' => $r->created_at?->toIso8601String(),
        ];

        if ($this->detail) {
            $payload['items'] = ReturnItemResource::collection($r->items)->resolve($request);
        }

        if ($this->admin && $this->detail) {
            $payload['receipts'] = $r->receipts()->get()->map(fn ($receipt) => [
                'id' => (string) $receipt->id,
                'receivedById' => $receipt->received_by_id !== null ? (string) $receipt->received_by_id : null,
                'receivedAt' => $receipt->received_at?->toIso8601String(),
            ])->all();

            $payload['inspections'] = $r->inspections()->get()->map(fn ($inspection) => [
                'id' => (string) $inspection->id,
                'inspectedById' => $inspection->inspected_by_id !== null ? (string) $inspection->inspected_by_id : null,
                'inspectedAt' => $inspection->inspected_at?->toIso8601String(),
                'itemsResult' => $inspection->items_result,
                'overallNotes' => $inspection->overall_notes,
            ])->all();

            $payload['dispositions'] = $r->dispositions()->get()->map(fn ($d) => [
                'id' => (string) $d->id,
                'returnItemId' => (string) $d->return_item_id,
                'dispositionType' => $d->disposition_type,
                'quantity' => (string) $d->quantity,
                'decidedById' => $d->decided_by_id !== null ? (string) $d->decided_by_id : null,
                'decidedAt' => $d->decided_at?->toIso8601String(),
                'notes' => $d->notes,
                // V8.3.2 §2 — RestockReturnItems skips a row once this is set, so the
                // console must be able to show which dispositions already moved.
                'restockedAt' => $d->restocked_at?->toIso8601String(),
            ])->all();

            $refund = Refund::query()->where('return_request_id', $r->id)->latest('id')->first();
            $payload['refund'] = $refund !== null
                ? RefundResource::make($refund, admin: true)->resolve($request)
                : null;
        }

        return $payload;
    }
}
