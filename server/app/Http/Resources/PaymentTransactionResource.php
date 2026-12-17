<?php

namespace App\Http\Resources;

use App\Models\PaymentTransaction;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Append-only ledger row projection (V7 §14). Staff-only surface: every money
 * movement is visible with its actor and idempotency key. Historical rows are
 * immutable — corrections appear as compensating entries, never edits.
 *
 * @mixin PaymentTransaction
 */
final class PaymentTransactionResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PaymentTransaction $t */
        $t = $this->resource;

        return [
            'id' => (string) $t->id,
            'uuid' => $t->uuid,
            'orderId' => (string) $t->order_id,
            'intentId' => $t->payment_intent_id !== null ? (string) $t->payment_intent_id : null,
            'attemptId' => $t->payment_attempt_id !== null ? (string) $t->payment_attempt_id : null,
            'type' => $t->type,
            'typeLabel' => __('payments.transaction_types.'.$t->type),
            'amountMinor' => $t->amount_minor,
            'currency' => $t->currency,
            'status' => $t->status,
            'providerRef' => $t->provider_ref,
            'actorId' => $t->actor_id !== null ? (string) $t->actor_id : null,
            'actorRole' => $t->actor_role,
            'idempotencyKey' => $t->idempotency_key,
            'createdAt' => $t->created_at?->toIso8601String(),
        ];
    }
}
