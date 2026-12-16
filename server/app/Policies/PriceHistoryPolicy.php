<?php

namespace App\Policies;

use App\Models\PriceHistory;
use App\Models\User;

/**
 * Price-history reads (Backend V5 §25 / §29 / §32).
 *
 * The ledger is append-only and written exclusively by the engine/actions, so no
 * create/update/delete ability is exposed here. Querying it — for reconciliation
 * or audit — requires the admin-only `pricingHistory` capability.
 */
final class PriceHistoryPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('pricingHistory');
    }

    public function view(User $actor, PriceHistory $entry): bool
    {
        return $actor->canPermission('pricingHistory');
    }
}
