<?php

namespace App\Policies;

use App\Models\Product;
use App\Models\User;

/**
 * Product administration (V3 §15). Public reads bypass policies entirely (the
 * catalog controller only ever returns published rows); every mutation requires
 * the `products` capability. Confidential cost / margin visibility is a separate
 * `products.costPrice` / `products.margin` grant so a manager with plain
 * `products` can edit a product without ever seeing its cost (§07).
 */
final class ProductPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('products');
    }

    public function view(User $actor, Product $product): bool
    {
        return $actor->canPermission('products');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('products');
    }

    public function update(User $actor, Product $product): bool
    {
        return $actor->canPermission('products');
    }

    public function delete(User $actor, Product $product): bool
    {
        return $actor->canPermission('products');
    }

    /**
     * The ability is also used at class level (`authorize('publish', Product::class)`
     * for the bulk lifecycle). The gate drops a leading class-name argument before
     * it calls the policy, so the row has to stay optional — otherwise the
     * class-level call dies with an ArgumentCountError (HTTP 500).
     */
    public function publish(User $actor, ?Product $product = null): bool
    {
        return $actor->canPermission('products');
    }

    /** Whether the caller may see the confidential cost price (§07). */
    public function viewCost(User $actor, Product $product): bool
    {
        return $actor->canPermission('products.costPrice');
    }

    public function manageRelations(User $actor, Product $product): bool
    {
        return $actor->canPermission('products');
    }
}
