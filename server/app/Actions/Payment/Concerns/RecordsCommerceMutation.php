<?php

namespace App\Actions\Payment\Concerns;

use App\Enums\AuditEvent;
use App\Events\CommerceEvent;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Shared audit/realtime plumbing for the V7 commerce write paths (payments,
 * refunds, returns, delivery — §14/§23/§35). One CommerceEvent dispatch
 * produces the append-only audit row (RecordCommerceAudit) AND the post-commit
 * Reverb envelope. Money/RMA entities are confidential: hints carry ids and
 * status tokens ONLY — never bank references, evidence paths or card data.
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
    }
}
