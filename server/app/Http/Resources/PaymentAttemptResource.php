<?php

namespace App\Http\Resources;

use App\Models\PaymentAttempt;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Payment attempt projection (V7 §12). Provider metadata is private: the
 * customer projection never sees references, raw payloads or failure internals
 * beyond a stable reason code (§09/§15).
 *
 * @mixin PaymentAttempt
 */
final class PaymentAttemptResource extends JsonResource
{
    public function __construct(
        PaymentAttempt $resource,
        private readonly bool $admin = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PaymentAttempt $a */
        $a = $this->resource;

        $payload = [
            'id' => (string) $a->id,
            'uuid' => $a->uuid,
            'providerCode' => $a->provider_code,
            'amountMinor' => $a->amount_minor,
            'status' => $a->status,
            'authorizedAt' => $a->authorized_at?->toIso8601String(),
            'capturedAt' => $a->captured_at?->toIso8601String(),
            'failedAt' => $a->failed_at?->toIso8601String(),
            'createdAt' => $a->created_at?->toIso8601String(),
        ];

        if ($this->admin) {
            $payload['providerRef'] = $a->provider_ref;
            $payload['failureReasonCode'] = $a->failure_reason_code;
        }

        return $payload;
    }
}
