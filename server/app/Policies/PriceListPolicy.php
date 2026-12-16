<?php

namespace App\Policies;

use App\Models\PriceList;
use App\Models\User;

/**
 * Price-list administration (Backend V5 §07 / §29 / §32).
 *
 * Confidential: every action requires the dedicated priceLists capability (admin
 * only by default — not a manager grant). Item writes ride the parent list's
 * permission; importing price-list rows uses the separate priceListImport grant
 * so bulk tooling can be delegated without full list-edit rights (§31).
 */
final class PriceListPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function view(User $actor, PriceList $list): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function update(User $actor, PriceList $list): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function retire(User $actor, PriceList $list): bool
    {
        return $actor->canPermission('priceLists');
    }

    /** Whole-set item replacement is a list write (§07). */
    public function manageItems(User $actor, PriceList $list): bool
    {
        return $actor->canPermission('priceLists');
    }

    public function import(User $actor): bool
    {
        return $actor->canPermission('priceListImport') || $actor->canPermission('priceLists');
    }
}
