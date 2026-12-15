<?php

namespace App\Actions\Catalog\Concerns;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Support\MoneyParser;
use Illuminate\Http\Request;

/**
 * Shared plumbing for the catalog write Actions (V3 §14 / §15).
 *
 * Centralises three cross-cutting rules so every Action behaves identically:
 *   • Optimistic concurrency — a supplied expectedVersion that no longer matches
 *     the row is refused with VERSION_CONFLICT (§04); a successful write bumps it.
 *   • Audit + realtime — a single CatalogEvent dispatch records the append-only
 *     audit row AND broadcasts the frontend envelope after commit (§15 / §25).
 *   • Cache invalidation — the affected public cache family is versioned AFTER
 *     the transaction commits so stale projections never serve (§24).
 */
trait RecordsCatalogMutation
{
    /** @param  list<string>  $entityIds */
    protected function emit(
        Request $request,
        AuditEvent $audit,
        string $broadcastType,
        string $targetType,
        ?string $targetId,
        array $entityIds,
        ?User $actor,
        array $hint = [],
        array $changedFields = [],
        array $auditMeta = [],
        ?int $version = null,
        bool $adminOnly = false,
    ): void {
        event(new CatalogEvent(
            audit: $audit,
            broadcastType: $broadcastType,
            entityIds: $entityIds,
            actor: $actor,
            targetType: $targetType,
            targetId: $targetId,
            hint: $hint,
            changedFields: $changedFields,
            version: $version,
            adminOnly: $adminOnly,
            auditMeta: $auditMeta,
            requestId: (string) $request->attributes->get('lumex_request_id'),
        ));
    }

    /**
     * Refuse a write whose optimistic-lock token is stale (§04). No-op when the
     * caller did not supply an expectedVersion (last-write-wins for imports).
     */
    protected function guardVersion(int $currentVersion, mixed $expectedVersion): void
    {
        if ($expectedVersion !== null && (int) $expectedVersion !== $currentVersion) {
            throw new ApiException(409, 'VERSION_CONFLICT', __('catalog.errors.VERSION_CONFLICT'));
        }
    }

    /**
     * Atomically bump a row's version column. Uses an incremental UPDATE so two
     * concurrent writers never clobber each other's counter via a stale read.
     */
    protected function bumpVersion(object $model): void
    {
        $model->newQueryWithoutScopes()
            ->where($model->getKeyName(), $model->getKey())
            ->increment('version');
    }

    protected function toMinor(mixed $majorUnits): ?int
    {
        return MoneyParser::toMinor($majorUnits);
    }
}
