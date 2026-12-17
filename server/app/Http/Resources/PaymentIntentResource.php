<?php

namespace App\Http\Resources;

use App\Models\PaymentIntent;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Payment intent projection (V7 §12/§15). Amounts are integer minor units.
 * The bank reference is PRIVATE evidence metadata and is structurally absent
 * from every projection (§09). The customer projection additionally hides
 * internal ids of attempts/ledger until an admin asks for them.
 *
 * @mixin PaymentIntent
 */
final class PaymentIntentResource extends JsonResource
{
    public function __construct(
        PaymentIntent $resource,
        private readonly bool $admin = false,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PaymentIntent $i */
        $i = $this->resource;

        $payload = [
            'id' => (string) $i->id,
            'uuid' => $i->uuid,
            'orderId' => (string) $i->order_id,
            'orderNumber' => $i->order?->order_number,
            'amountMinor' => $i->amount_minor,
            'collectedMinor' => $i->collected_minor,
            'refundedMinor' => $i->refunded_minor,
            'currency' => $i->currency,
            'methodCode' => $i->method_code,
            'status' => $i->status,
            'statusLabel' => __('payments.intent_statuses.'.$i->status),
            'expiresAt' => $i->expires_at?->toIso8601String(),
            'createdAt' => $i->created_at?->toIso8601String(),
        ];

        if ($this->admin && $this->detail) {
            $payload['attempts'] = PaymentAttemptResource::collection($i->attempts)->resolve($request);
            $payload['evidenceCount'] = $i->evidence()->count();
            $payload['version'] = $i->version;
        }

        return $payload;
    }
}
