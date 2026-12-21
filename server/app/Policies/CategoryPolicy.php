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

    /**
     * The ability is also used at tree level (`authorize('update', Category::class)`
     * for the whole-tree reorder). The gate drops a leading class-name argument
     * before it calls the policy, so the row has to stay optional — otherwise
     * the class-level call dies with an ArgumentCountError (HTTP 500).
     */
    public function update(User $actor, ?Category $category = null): bool
    {
        return $actor->canPermission('categories');
    }

    public function delete(User $actor, Category $category): bool
    {
        // Deleting a category with products is refused in the Action with
        // CATEGORY_IN_USE; the policy only checks the capability.
        return $actor->canPermission('categories');
    }

    /**
     * BUG-002: dedicated ability points per lifecycle verb (all gated on the
     * `categories` capability) so the controller authorises the exact action; the
     * archive/restore/purge safety rules live in ManageCategoryLifecycle.
     */
    public function publish(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }

    public function archive(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }

    public function restore(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }

    public function forceDelete(User $actor, Category $category): bool
    {
        return $actor->canPermission('categories');
    }
}
