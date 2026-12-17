<?php

namespace App\Http\Resources;

use App\Models\Refund;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Refund obligation projection (V7 §38-§40). A refund records what MUST be
 * returned — it is never proof that money moved; `status` tells the whole
 * story. Provider references are staff-only (§40). Item-level allocations are
 * included in the detail projection so deterministic remainder math is auditable (§38).
 *
 * @mixin Refund
 */
final class RefundResource extends JsonResource
{
    public function __construct(
        Refund $resource,
        private readonly bool $admin = false,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var Refund $r */
        $r = $this->resource;

        $payload = [
            'id' => (string) $r->id,
            'uuid' => $r->uuid,
            'orderId' => (string) $r->order_id,
            'orderNumber' => $r->order?->order_number,
            'paymentIntentId' => $r->payment_intent_id !== null ? (string) $r->payment_intent_id : null,
            'returnRequestId' => $r->return_request_id !== null ? (string) $r->return_request_id : null,
            'source' => $r->source,
            'amountMinor' => $r->amount_minor,
            'currency' => $r->currency,
            'status' => $r->status,
            'executionMethod' => $r->execution_method,
            'approvedAt' => $r->approved_at?->toIso8601String(),
            'executedAt' => $r->executed_at?->toIso8601String(),
            'createdAt' => $r->created_at?->toIso8601String(),
        ];

        if ($this->admin) {
            $payload['providerRef'] = $r->provider_ref;
            $payload['approvedById'] = $r->approved_by_id !== null ? (string) $r->approved_by_id : null;
            $payload['executedById'] = $r->executed_by_id !== null ? (string) $r->executed_by_id : null;
        }

        if ($this->admin && $this->detail) {
            $payload['allocations'] = RefundAllocationResource::collection($r->allocations)->resolve($request);
        }

        return $payload;
    }
}
