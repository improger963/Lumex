<?php

namespace App\Actions\Inventory\Concerns;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Events\InventoryChangedEvent;
use App\Events\StockChangedEvent;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\User;
use App\Support\CatalogCache;
use App\Support\MoneyParser;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Shared plumbing for inventory/procurement write Actions (V4 §09 / §25 / §26).
 *
 * Mirrors the V3 RecordsCatalogMutation contract — audit row + typed realtime
 * envelope from a single event dispatch, optimistic concurrency, and cache
 * invalidation strictly AFTER commit — but defaults broadcasts to the private
 * admin channel because inventory documents (suppliers, POs, costs) are
 * confidential (§26). Public traffic is limited to the `stock.changed`
 * availability hint the storefront already listens for (§21 / §26); it never
 * carries quantities, warehouses or costs.
 *
 * CatalogEvent is the generic V3 domain-event transport (audit listener +
 * frontend envelope shape); V4 reuses it rather than competing pipelines.
 */
trait RecordsInventoryMutation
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
        ?int $version = null,
        bool $adminOnly = true,
        array $auditMeta = [],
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
     * Public availability signal (§21 / §26): one `stock.changed` event per
     * batch on the public channel with ONLY public-safe hints (product ids and
     * the availability token). No warehouse, quantity, reservation or cost
     * data may ride here.
     *
     * Deliberately broadcast-only — the audit row belongs to emit() above, so
     * an idempotent retry can never double-log through the public signal (§26).
     *
     * @param  list<string>  $productIds
     */
    protected function publishAvailability(
        Request $request,
        array $productIds,
        ?User $actor,
        string $availability,
    ): void {
        if ($productIds === []) {
            return;
        }

        event(new StockChangedEvent($productIds, $availability, $actor));
    }

    /**
     * Admin "Inventory changed" (§26): dispatched alongside balance-moving
     * operations (adjustments, transfers, receipts, counts, returns) that have
     * already emitted their own typed document event + audit row. This helper
     * never audits — it is the generic invalidation cue admin views subscribe
     * to, carrying document references and product ids only.
     *
     * @param  list<string>  $productIds
     * @param  array<string, mixed>  $hint  admin-safe document hint (no costs, no quantities)
     * @param  list<string>  $changedFields
     */
    protected function publishInventory(
        array $productIds,
        ?User $actor,
        array $hint = [],
        array $changedFields = ['onHand'],
    ): void {
        event(new InventoryChangedEvent('inventory.changed', $productIds, $actor, $hint, $changedFields));
    }

    /**
     * Drop derived inventory read caches and the public product projections
     * whose availability just changed (§25). Called after the DB commit —
     * version bumps are O(1) family invalidations, never SCANs.
     *
     * @param  list<string>  $families
     */
    protected function invalidateInventory(CatalogCache $cache, array $families = ['availability', 'lowstock', 'product', 'filters', 'search']): void
    {
        foreach ($families as $family) {
            $cache->forgetFamily($family);
        }
    }

    /** Refuse a write whose optimistic-lock token is stale (§09). */
    protected function guardVersion(int $currentVersion, mixed $expectedVersion): void
    {
        if ($expectedVersion !== null && (int) $expectedVersion !== $currentVersion) {
            throw new ApiException(409, 'VERSION_CONFLICT', __('inventory.errors.VERSION_CONFLICT'));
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

    /** Public-safe availability token derived from a post-write balance (§21). */
    protected function availabilityToken(InventoryBalance $balance): string
    {
        $available = Qty::sub((string) $balance->on_hand_qty, (string) $balance->reserved_qty);

        return Qty::lte($available, '0') ? 'out_of_stock' : 'in_stock';
    }
}
