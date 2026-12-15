<?php

namespace App\Policies;

use App\Models\Category;
use App\Models\User;

/**
 * Category administration (V3 §05 / §15). All management abilities require the
 * `categories` capability; the tree-depth / circular-parent / in-use guards live
 * in the Actions rather than here.
 */
final class CategoryPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('categories');
    }

    public function view(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('categories');
    }

    public function update(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }

    public function delete(User $actor, Category $category): bool
    {
        // Deleting a category with products is refused in the Action with
        // CATEGORY_IN_USE; the policy only checks the capability.
        return $actor->canPermission('categories');
    }
}
