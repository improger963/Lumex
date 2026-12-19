<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Actions\Catalog\Concerns\ResolvesReservedIdentifiers;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Category;
use App\Models\User;
use App\Support\CatalogCache;
use App\Support\Slug;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Create / update a category (V3 §05).
 *
 * Enforces the hierarchy rules the model deliberately leaves to the domain
 * layer: bounded MAX_DEPTH, no circular parentage, stable-but-unique slugs, and
 * AR/RU translation parity. Publishing stamps published_at once; the actual
 * storefront visibility is the `published()` scope on the query side.
 *
 * BUG-001 (same class as brands): `categories.slug` is UNIQUE while the row is
 * soft-deleting, so an archived category keeps reserving its slug. An explicit slug
 * is checked across archived rows and refused with a named 409 instead of being
 * renamed or hitting the index; an omitted slug on PATCH is preserved.
 */
final class UpsertCategory
{
    use RecordsCatalogMutation;
    use ResolvesReservedIdentifiers;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input  validated CategoryRequest payload
     */
    public function handle(User $actor, ?Category $category, array $input): Category
    {
        $isCreate = $category === null;

        $result = DB::transaction(function () use ($actor, $category, $input, $isCreate): Category {
            $parent = $this->resolveParent($category, $input);
            $depth = $parent === null ? 0 : $parent->depth + 1;
            $maxDepth = (int) config('lumex.catalog.max_depth', Category::MAX_DEPTH);
            if ($depth > $maxDepth) {
                throw new ApiException(422, 'MAX_DEPTH', __('catalog.errors.MAX_DEPTH'));
            }

            if (! $isCreate) {
                $this->guardVersion((int) $category->version, $input['expectedVersion'] ?? null);
            }

            $nameSeeds = array_filter([$input['name']['hy'] ?? null, $input['name']['ru'] ?? null, $input['slug'] ?? null]);

            // Absent `slug` on PATCH keeps the current identifier; explicit null re-derives.
            $explicitSlug = array_key_exists('slug', $input) && $input['slug'] !== null
                ? (string) $input['slug']
                : ($isCreate ? null : $category->slug);

            $slug = $this->resolveSlug($explicitSlug, $nameSeeds, $category?->id);

            $attrs = [
                'parent_id' => $parent?->id,
                'slug' => $slug,
                'depth' => $depth,
                'sort_order' => (int) ($input['order'] ?? $category?->sort_order ?? 0),
                'is_active' => (bool) ($input['isActive'] ?? $category?->is_active ?? true),
                'is_published' => (bool) ($input['isPublished'] ?? $category?->is_published ?? false),
            ];
            if (array_key_exists('image', $input)) {
                $attrs['image'] = $input['image'];
            }

            if ($isCreate) {
                $category = Category::query()->create($attrs);
            } else {
                $category->forceFill($attrs)->save();
                $this->bumpVersion($category);
            }

            // Publication timestamp is written once on the first publish.
            if ($category->is_published && $category->published_at === null) {
                $category->forceFill(['published_at' => Carbon::now()])->save();
            }

            $category->setTranslations($this->translationMap($input));

            $this->emit(
                $this->request,
                $isCreate ? AuditEvent::CategoryCreated : AuditEvent::CategoryUpdated,
                $isCreate ? 'category.created' : 'category.changed',
                'category',
                (string) $category->id,
                [(string) $category->id],
                $actor,
                hint: ['slug' => $category->slug, 'parentId' => $category->parent_id !== null ? (string) $category->parent_id : null],
                changedFields: array_keys($attrs),
                auditMeta: ['slug' => $category->slug],
                version: (int) $category->version,
                adminOnly: ! $category->is_published,
            );

            return $category->refresh();
        });

        // Cache bust only after the transaction has committed (§24).
        $this->invalidate();

        return $result;
    }

    /**
     * Full subtree invalidation is cheap via the versioned family bump; a
     * category edit can move/descend many products, so we bust the whole family.
     */
    public function invalidate(): void
    {
        $this->cache->forgetFamily('category');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');
    }

    /**
     * Operator-typed slug → hard uniqueness over live AND archived rows (BUG-001);
     * derived slug → suffix against live rows, then the same archived re-check so
     * the write can never collide with the UNIQUE index.
     *
     * @param  list<string|null>  $nameSeeds
     */
    private function resolveSlug(?string $explicit, array $nameSeeds, ?int $ignoreId): string
    {
        $slug = $explicit ?? $this->uniqueSlug(Slug::make(null, $nameSeeds, 'cat'), $ignoreId);

        $this->assertIdentifierFree(Category::class, 'slug', $slug, 'slug', 'CATEGORY_SLUG_TAKEN', $ignoreId, [
            'is_published' => 'isPublished',
            'is_active' => 'isActive',
        ]);

        return $slug;
    }

    /**
     * Un-trash an archived category (BUG-001). Visibility is left exactly as it was;
     * republishing is the operator's call. The slug belongs to this row, so nothing
     * is renamed and no duplicate node appears.
     */
    public function restore(User $actor, Category $category): Category
    {
        if (! $category->trashed()) {
            throw new ApiException(422, 'NOT_ARCHIVED', __('catalog.errors.NOT_ARCHIVED'));
        }

        $result = DB::transaction(function () use ($actor, $category): Category {
            $category->restore();
            $this->bumpVersion($category);

            $this->emit(
                $this->request,
                AuditEvent::CategoryRestored,
                'category.changed',
                'category',
                (string) $category->id,
                [(string) $category->id],
                $actor,
                hint: ['slug' => $category->slug, 'parentId' => $category->parent_id !== null ? (string) $category->parent_id : null],
                changedFields: ['deleted_at'],
                auditMeta: ['slug' => $category->slug],
                version: (int) $category->version,
                adminOnly: ! $category->is_published,
            );

            return $category->refresh();
        });

        $this->invalidate();

        return $result;
    }

    /**
     * @param  array<string, mixed>  $input
     */
    private function resolveParent(?Category $category, array $input): ?Category
    {
        if (! array_key_exists('parentId', $input)) {
            return $category?->parent_id !== null ? Category::query()->find($category->parent_id) : null;
        }
        if ($input['parentId'] === null) {
            return null;
        }

        $parent = Category::query()->find((int) $input['parentId']);
        if ($parent === null) {
            throw new ApiException(422, 'INVALID_PARENT', __('catalog.errors.INVALID_PARENT'));
        }
        // A category cannot be placed under itself or any of its own descendants.
        if ($category !== null && $parent->id === $category->id) {
            throw new ApiException(422, 'CIRCULAR', __('catalog.errors.CIRCULAR'));
        }
        if ($category !== null && in_array($parent->id, $this->descendantIds($category), true)) {
            throw new ApiException(422, 'CIRCULAR', __('catalog.errors.CIRCULAR'));
        }

        return $parent;
    }

    /**
     * @return list<int>
     */
    private function descendantIds(Category $root): array
    {
        $ids = [(int) $root->id];
        $frontier = $ids;
        $guard = 0;
        while ($frontier !== [] && $guard++ < (int) config('lumex.catalog.max_depth', 4) + 2) {
            $children = array_map('intval', DB::table('categories')->whereIn('parent_id', $frontier)->pluck('id')->all());
            $children = array_values(array_diff($children, $ids));
            if ($children === []) {
                break;
            }
            $ids = array_merge($ids, $children);
            $frontier = $children;
        }

        return $ids;
    }

    private function uniqueSlug(string $base, ?int $ignoreId): string
    {
        $slug = $base;
        $i = 1;
        while (Category::query()->where('slug', $slug)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $slug = $base.'-'.++$i;
        }

        return $slug;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, array<string, string|null>>
     */
    private function translationMap(array $input): array
    {
        $map = [];
        foreach (['name', 'description', 'seo_title', 'seo_description', 'seo_keywords'] as $field) {
            $source = match ($field) {
                'seo_title' => $input['seo']['title'] ?? null,
                'seo_description' => $input['seo']['description'] ?? null,
                'seo_keywords' => $input['seo']['keywords'] ?? null,
                default => $input[$field] ?? null,
            };
            if (! is_array($source)) {
                continue;
            }
            foreach ($source as $locale => $value) {
                $map[$locale][$field] = $value;
            }
        }

        return $map;
    }
}
