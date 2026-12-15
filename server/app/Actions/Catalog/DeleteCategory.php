<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Safe category removal (V3 §05).
 *
 * Deletion is refused while the category still holds products (unsafe-deletion
 * prevention); the caller may explicitly reassign them first. Child categories
 * are reparented to the removed node's parent so the tree never strands rows.
 * The category itself is soft-deleted (translations cascade with it) — originals
 * are preserved, never hard-purged (§04 / §21).
 */
final class DeleteCategory
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, Category $category, ?int $reassignTo = null): void
    {
        DB::transaction(function () use ($actor, $category, $reassignTo): void {
            $productIds = Product::query()->where('category_id', $category->id)->pluck('id')->all();

            if (count($productIds) > 0 && $reassignTo === null) {
                throw new ApiException(409, 'CATEGORY_IN_USE', __('catalog.errors.CATEGORY_IN_USE'));
            }

            if ($reassignTo !== null) {
                $target = Category::query()->find($reassignTo);
                if ($target === null || $target->id === $category->id) {
                    throw new ApiException(422, 'INVALID_PARENT', __('catalog.errors.INVALID_PARENT'));
                }
                Product::query()->where('category_id', $category->id)
                    ->update(['category_id' => $target->id]);
            }

            // Reparent direct children to this node's parent (or make them roots).
            Category::query()->where('parent_id', $category->id)
                ->update(['parent_id' => $category->parent_id]);

            $affected = [$category->id, ...$productIds];
            $category->delete();

            $this->emit(
                $this->request,
                AuditEvent::CategoryDeleted,
                'category.deleted',
                'category',
                (string) $category->id,
                array_map('strval', $affected),
                $actor,
                hint: ['slug' => $category->slug],
                auditMeta: ['slug' => $category->slug, 'reassigned' => $reassignTo !== null],
                adminOnly: true,
            );
        });

        $this->cache->forgetFamily('category');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');
    }
}
