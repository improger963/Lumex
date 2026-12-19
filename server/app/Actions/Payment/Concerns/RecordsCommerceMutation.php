<?php

namespace App\Actions\Payment\Concerns;

use App\Enums\AuditEvent;
use App\Events\CommerceEvent;
use App\Events\CustomerCommerceEvent;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Shared audit/realtime plumbing for the V7 commerce write paths (payments,
 * refunds, returns, delivery — §14/§23/§35). One CommerceEvent dispatch
 * produces the append-only audit row (RecordCommerceAudit) AND the post-commit
 * Reverb envelope. Money/RMA entities are confidential: the staff hint may
 * carry internal amounts, but never bank references, evidence paths or card
 * data — and since audit F10 the owning customer only ever receives the
 * allowlisted CustomerCommerceEvent projection, never this envelope.
 */
trait RecordsCommerceMutation
{
    protected function emitCommerce(
        AuditEvent $audit,
        string $broadcastType,
        array $entityIds,
        ?User $actor = null,
        string $targetType = 'payment_intent',
        ?string $targetId = null,
        array $hint = [],
        array $auditMeta = [],
        ?int $customerUserId = null,
        ?Request $request = null,
    ): void {
        event(new CommerceEvent(
            audit: $audit,
            broadcastType: $broadcastType,
            entityIds: array_map(strval(...), $entityIds),
            actor: $actor,
            targetType: $targetType,
            targetId: $targetId,
            hint: $hint,
            auditMeta: $auditMeta,
            requestId: $request !== null ? (string) $request->attributes->get('lumex_request_id') : null,
            customerUserId: $customerUserId,
        ));

        // Audit F10 — the customer's own channel gets a separate projection:
        // same type (so client invalidation stays type-driven), allowlisted
        // hint, no audit row, no staff identity. The staff hint above is never
        // reused verbatim for the customer.
        if ($customerUserId !== null) {
            event(new CustomerCommerceEvent(
                broadcastType: $broadcastType,
                customerUserId: $customerUserId,
                hint: $hint,
            ));
        }
    }
}
