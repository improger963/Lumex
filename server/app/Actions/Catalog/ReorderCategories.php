<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\Category;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Reorder a sibling set under one parent (V3 §05), matching the frontend
 * reorderCategories(parentId, orderedIds) contract. Sort order is written
 * positionally; depth is recomputed defensively so a reorder that also reparents
 * (ids moved under a different node) never leaves stale depths.
 */
final class ReorderCategories
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  list<int>  $orderedIds
     */
    public function handle(User $actor, ?int $parentId, array $orderedIds): void
    {
        $parentDepth = $parentId !== null ? (Category::query()->find($parentId)?->depth ?? 0) : -1;

        DB::transaction(function () use ($actor, $parentId, $orderedIds, $parentDepth): void {
            foreach (array_values($orderedIds) as $index => $id) {
                Category::query()->whereKey($id)->update([
                    'parent_id' => $parentId,
                    'sort_order' => $index,
                    'depth' => $parentDepth + 1,
                ]);
            }

            $this->emit(
                $this->request,
                AuditEvent::CategoryUpdated,
                'category.reordered',
                'category',
                $parentId !== null ? (string) $parentId : 'root',
                array_map('strval', $orderedIds),
                $actor,
                auditMeta: ['parentId' => $parentId, 'count' => count($orderedIds)],
                adminOnly: true,
            );
        });

        $this->cache->forgetFamily('category');
        $this->cache->forgetFamily('filters');
    }
}
