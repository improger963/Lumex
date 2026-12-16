<?php

namespace App\Actions\Order\Concerns;

use App\Enums\AuditEvent;
use App\Events\OrderEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Shared plumbing for the order/cart/checkout write Actions (Backend V6 §35/§37).
 *
 * Centralises the three cross-cutting rules so every Action behaves identically:
 *   • Optimistic concurrency — a stale expectedVersion is VERSION_CONFLICT (§03);
 *     a successful write bumps the row version atomically.
 *   • Audit + realtime — one OrderEvent dispatch produces the append-only audit
 *     row (RecordOrderAudit) AND the post-commit Reverb envelope (§35/§37). Orders
 *     are confidential, so the event never targets the public channel.
 */
trait RecordsOrderMutation
{
    protected function emit(
        Request $request,
        AuditEvent $audit,
        string $broadcastType,
        array $entityIds,
        ?User $actor,
        string $targetType = 'order',
        ?string $targetId = null,
        array $hint = [],
        array $changedFields = [],
        ?int $version = null,
        array $auditMeta = [],
        ?int $customerUserId = null,
    ): void {
        event(new OrderEvent(
            audit: $audit,
            broadcastType: $broadcastType,
            entityIds: array_map(strval(...), $entityIds),
            actor: $actor,
            targetType: $targetType,
            targetId: $targetId,
            hint: $hint,
            changedFields: $changedFields,
            version: $version,
            auditMeta: $auditMeta,
            requestId: (string) $request->attributes->get('lumex_request_id'),
            customerUserId: $customerUserId,
        ));
    }

    protected function guardVersion(int $currentVersion, mixed $expectedVersion): void
    {
        if ($expectedVersion !== null && (int) $expectedVersion !== $currentVersion) {
            throw new ApiException(409, 'VERSION_CONFLICT', __('orders.errors.VERSION_CONFLICT'));
        }
    }

    protected function bumpVersion(object $model): void
    {
        $model->newQueryWithoutScopes()
            ->where($model->getKeyName(), $model->getKey())
            ->increment('version');
    }
}
