<?php

namespace App\Actions\Pricing\Concerns;

use App\Enums\AuditEvent;
use App\Events\PricingEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Support\MoneyParser;
use Illuminate\Http\Request;

/**
 * Centralises the cross-cutting rules so every commercial write behaves
 * identically to the catalog/inventory paths:
 *   • Optimistic concurrency — a supplied expectedVersion that no longer
 *     matches the row is refused with VERSION_CONFLICT (§33).
 *   • Audit + realtime — a single PricingEvent dispatch records the
 *     append-only audit row AND broadcasts the frontend envelope after
 *     commit (§32 / §35). Pricing broadcasts default to the private admin
 *     channel; only storefront-safe types opt into the public one.
 *   • Money inputs go through MoneyParser — the only float-tolerant boundary.
 */
trait RecordsPricingMutation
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
        bool $adminOnly = true,
        array $invalidates = [],
    ): void {
        event(new PricingEvent(
            audit: $audit,
            broadcastType: $broadcastType,
            entityIds: $entityIds,
            actor: $actor,
            targetType: $targetType,
            targetId: $targetId,
            hint: $hint,
            changedFields: $changedFields,
            version: $version,
            // Coupon and price configurations are confidential (§18/§35).
            adminOnly: $adminOnly,
            auditMeta: $auditMeta,
            requestId: (string) $request->attributes->get('lumex_request_id'),
            invalidates: $invalidates,
        ));
    }

    /** Refuse a write whose optimistic-lock token is stale (§33). */
    protected function guardVersion(int $currentVersion, mixed $expectedVersion): void
    {
        if ($expectedVersion !== null && (int) $expectedVersion !== $currentVersion) {
            throw new ApiException(409, 'VERSION_CONFLICT', __('catalog.errors.VERSION_CONFLICT'));
        }
    }

    /** Incremental UPDATE so concurrent writers never clobber the counter. */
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
