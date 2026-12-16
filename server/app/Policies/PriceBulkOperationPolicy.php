<?php

namespace App\Policies;

use App\Models\PriceBulkOperation;
use App\Models\User;

/**
 * Bulk price operations (Backend V5 §30 / §29 / §32).
 *
 * Multi-row price changes are gated by the admin-only `bulkPrices` capability.
 * The two-step preview → confirm flow means a draft preview and its execution
 * share the same grant; nothing is applied until an operator with this
 * capability confirms, and every confirmed write is journalled to price history.
 */
final class PriceBulkOperationPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('bulkPrices');
    }

    public function view(User $actor, PriceBulkOperation $operation): bool
    {
        return $actor->canPermission('bulkPrices');
    }

    public function preview(User $actor): bool
    {
        return $actor->canPermission('bulkPrices');
    }

    public function confirm(User $actor, PriceBulkOperation $operation): bool
    {
        return $actor->canPermission('bulkPrices');
    }
}
