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
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Explicit category lifecycle management (BUG-002), mirroring ManageBrandLifecycle
 * but honouring the hierarchy constraints unique to categories:
 *   • archive is a reversible soft delete (products keep their category_id — a soft
 *     delete never fires the ON DELETE SET NULL, so nothing is orphaned);
 *   • restore un-trashes only and never auto-publishes (delegated to UpsertCategory);
 *   • purge is blocked while ANY product (live or archived) OR any child category
 *     still references the node, because a physical delete would SET NULL those
 *     FKs and silently orphan merchandise / split the tree. It also refuses while the
 *     node still has an un-reassignable descendant, so the tree is never corrupted.
 *
 * Every transition emits `category.changed` so RealtimeClient maps it to the
 * categoryChanged domain and the affected query families are invalidated.
 */
final class ManageCategoryLifecycle
{
    use RecordsCatalogMutation;

    public const ACTIONS = ['activate', 'deactivate', 'publish', 'unpublish', 'archive'];

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly UpsertCategory $upsert,
    ) {}

    /**
     * @param  'activate'|'deactivate'|'publish'|'unpublish'|'archive'  $action
     */
    public function handle(User $actor, Category $category, string $action, ?int $expectedVersion = null): Category
    {
        if ($category->trashed() && $action !== 'archive') {
            throw new ApiException(409, 'CATEGORY_ARCHIVED', __('catalog.errors.CATEGORY_ARCHIVED'));
        }

        return match ($action) {
            'activate' => $this->setVisibility($actor, $category, true, null, AuditEvent::CategoryActivated, $expectedVersion),
            'deactivate' => $this->setVisibility($actor, $category, false, null, AuditEvent::CategoryDeactivated, $expectedVersion),
            'publish' => $this->setVisibility($actor, $category, true, true, AuditEvent::CategoryPublished, $expectedVersion),
            'unpublish' => $this->setVisibility($actor, $category, null, false, AuditEvent::CategoryUnpublished, $expectedVersion),
            'archive' => $this->archive($actor, $category, $expectedVersion),
            default => throw new ApiException(422, 'INVALID_TRANSITION', __('catalog.errors.INVALID_TRANSITION')),
        };
    }

    public function restore(User $actor, Category $category): Category
    {
        return $this->upsert->restore($actor, $category);
    }

    /**
     * Permanently delete an UNUSED category, freeing its UNIQUE slug. Products and
     * child categories are protected references — the purge refuses while any exist.
     */
    public function purge(User $actor, Category $category): void
    {
        $blocking = [
            'products' => Product::withTrashed()->where('category_id', $category->id)->count(),
            'children' => Category::withTrashed()->where('parent_id', $category->id)->where('id', '!=', $category->id)->count(),
        ];

        if ($blocking['products'] > 0 || $blocking['children'] > 0) {
            throw new ApiException(409, 'CATEGORY_PURGE_BLOCKED', __('catalog.errors.CATEGORY_PURGE_BLOCKED'), $blocking);
        }

        $id = (string) $category->id;
        $slug = $category->slug;

        DB::transaction(function () use ($actor, $category, $id, $slug): void {
            // Physical delete: category_translations + category_attribute cascade,
            // the UNIQUE slug is released for reuse.
            $category->forceDelete();

            $this->emit(
                $this->request,
                AuditEvent::CategoryPurged,
                'category.changed',
                'category',
                $id,
                [$id],
                $actor,
                hint: ['slug' => $slug],
                changedFields: ['purged'],
                auditMeta: ['slug' => $slug],
                adminOnly: true,
            );
        });

        $this->invalidate();
    }

    private function setVisibility(
        User $actor,
        Category $category,
        ?bool $isActive,
        ?bool $isPublished,
        AuditEvent $audit,
        ?int $expectedVersion,
    ): Category {
        $result = DB::transaction(function () use ($actor, $category, $isActive, $isPublished, $audit, $expectedVersion): Category {
            $this->guardVersion((int) $category->version, $expectedVersion);

            $changed = [];
            if ($isActive !== null && $category->is_active !== $isActive) {
                $category->is_active = $isActive;
                $changed[] = 'is_active';
            }
            if ($isPublished !== null && $category->is_published !== $isPublished) {
                $category->is_published = $isPublished;
                $changed[] = 'is_published';
            }
            if ($isPublished === true && $category->published_at === null) {
                $category->published_at = Carbon::now();
                $changed[] = 'published_at';
            }

            $category->save();
            $this->bumpVersion($category);

            $this->emit(
                $this->request,
                $audit,
                'category.changed',
                'category',
                (string) $category->id,
                [(string) $category->id],
                $actor,
                hint: ['slug' => $category->slug, 'parentId' => $category->parent_id !== null ? (string) $category->parent_id : null],
                changedFields: $changed === [] ? ['status'] : $changed,
                auditMeta: ['slug' => $category->slug],
                version: (int) $category->version,
                adminOnly: ! $category->is_published,
            );

            return $category->refresh();
        });

        $this->invalidate();

        return $result;
    }

    private function archive(User $actor, Category $category, ?int $expectedVersion): Category
    {
        $result = DB::transaction(function () use ($actor, $category, $expectedVersion): Category {
            $this->guardVersion((int) $category->version, $expectedVersion);

            // Soft delete: reversible, children keep their parent_id (restoring the
            // node re-links the branch) and products keep their category_id.
            $category->delete();
            $this->bumpVersion($category);

            $this->emit(
                $this->request,
                AuditEvent::CategoryArchived,
                'category.changed',
                'category',
                (string) $category->id,
                [(string) $category->id],
                $actor,
                hint: ['slug' => $category->slug],
                changedFields: ['deleted_at'],
                auditMeta: ['slug' => $category->slug],
                version: (int) $category->version,
                adminOnly: true,
            );

            return $category->refresh();
        });

        $this->invalidate();

        return $result;
    }

    private function invalidate(): void
    {
        $this->cache->forgetFamily('category');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');
    }
}
