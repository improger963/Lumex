<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\Category;
use App\Models\CategoryAttribute;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Full-sync the attribute set bound to a category (V3 §10).
 *
 * Each entry carries its per-category knobs (required / filterable / order).
 * Ids absent from the payload are detached; supplied ids are upserted into the
 * category_attribute pivot. Because this changes which facets and required
 * specs apply to the subtree, the attribute, filter and category caches are busted.
 *
 * @param  list<array{attributeId:int, isRequired?:bool, isFilterable?:bool, order?:int}>  $attributes
 */
final class AttachCategoryAttributes
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, Category $category, array $attributes): void
    {
        DB::transaction(function () use ($category, $attributes): void {
            $keep = [];
            foreach ($attributes as $entry) {
                $id = (int) $entry['attributeId'];
                $keep[] = $id;

                CategoryAttribute::query()->updateOrCreate(
                    ['category_id' => $category->id, 'attribute_definition_id' => $id],
                    [
                        'is_required' => (bool) ($entry['isRequired'] ?? false),
                        'is_filterable' => (bool) ($entry['isFilterable'] ?? true),
                        'sort_order' => (int) ($entry['order'] ?? 0),
                    ],
                );
            }

            // Detach any binding not present in the incoming set.
            DB::table('category_attribute')
                ->where('category_id', $category->id)
                ->whereNotIn('attribute_definition_id', $keep ?: [0])
                ->delete();
        });

        $this->emit(
            $this->request,
            AuditEvent::AttributeUpdated,
            'category.attributes_synced',
            'category',
            (string) $category->id,
            [(string) $category->id],
            $actor,
            hint: ['slug' => $category->slug, 'count' => count($attributes)],
            auditMeta: ['count' => count($attributes)],
            adminOnly: true,
        );

        $this->cache->forgetFamily('attribute');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('category');
    }
}
