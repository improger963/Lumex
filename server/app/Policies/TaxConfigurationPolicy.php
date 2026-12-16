<?php

namespace App\Policies;

use App\Models\TaxConfiguration;
use App\Models\User;

/**
 * Tax configuration administration (Backend V5 §21 / §29 / §32).
 *
 * Tax rows change what a customer is charged, so they are admin-only via the
 * dedicated `taxConfig` capability (never a manager grant). The engine fails
 * closed when no active row exists; policy only governs the read/write of the
 * configuration itself, never the tax split returned on a quote.
 */
final class TaxConfigurationPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('taxConfig');
    }

    public function view(User $actor, TaxConfiguration $tax): bool
    {
        return $actor->canPermission('taxConfig');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('taxConfig');
    }

    public function update(User $actor, TaxConfiguration $tax): bool
    {
        return $actor->canPermission('taxConfig');
    }

    public function delete(User $actor, TaxConfiguration $tax): bool
    {
        return $actor->canPermission('taxConfig');
    }
}
