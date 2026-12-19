<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Brand;
use App\Models\Product;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Explicit brand lifecycle management (BUG-002).
 *
 * Brands carry three independent state dimensions that the admin must be able to
 * drive deliberately instead of through one overloaded DELETE verb:
 *   • visibility — is_active / is_published (the storefront published() scope)
 *   • existence  — deleted_at (soft-delete == archived, restorable)
 *   • permanence — a physical forceDelete that frees the reserved UNIQUE slug
 *
 * Rules that make the UI trustworthy:
 *   • Visibility ops (activate/deactivate/publish/unpublish) are refused while the
 *     row is archived — restore it first, so an invisible row cannot be "published".
 *   • Archive is a soft delete (reversible). Restore un-trashes ONLY — it never
 *     auto-publishes; bringing something back and pushing it live are separate calls.
 *   • Purge is the ONLY destructive path. It physically removes the brand and its
 *     cascading brand_translations (freeing the slug for reuse) but is blocked while
 *     ANY product — live OR soft-deleted — still references it, so merchandise,
 *     orders, inventory and financial history are never orphaned or cascade-dropped.
 *
 * Every successful transition emits a single CatalogEvent (append-only audit +
 * Reverb broadcast) on the `brand.changed` type so RealtimeClient maps it to the
 * brandChanged domain and every affected query family is invalidated.
 */
final class ManageBrandLifecycle
{
    use RecordsCatalogMutation;

    public const ACTIONS = ['activate', 'deactivate', 'publish', 'unpublish', 'archive'];

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly UpsertBrand $upsert,
    ) {}

    /**
     * @param  'activate'|'deactivate'|'publish'|'unpublish'|'archive'  $action
     */
    public function handle(User $actor, Brand $brand, string $action, ?int $expectedVersion = null): Brand
    {
        if ($brand->trashed() && $action !== 'archive') {
            throw new ApiException(409, 'BRAND_ARCHIVED', __('catalog.errors.BRAND_ARCHIVED'));
        }

        return match ($action) {
            'activate' => $this->setVisibility($actor, $brand, true, null, AuditEvent::BrandActivated, $expectedVersion),
            'deactivate' => $this->setVisibility($actor, $brand, false, null, AuditEvent::BrandDeactivated, $expectedVersion),
            'publish' => $this->setVisibility($actor, $brand, true, true, AuditEvent::BrandPublished, $expectedVersion),
            'unpublish' => $this->setVisibility($actor, $brand, null, false, AuditEvent::BrandUnpublished, $expectedVersion),
            'archive' => $this->archive($actor, $brand, $expectedVersion),
            default => throw new ApiException(422, 'INVALID_TRANSITION', __('catalog.errors.INVALID_TRANSITION')),
        };
    }

    /**
     * Restore is delegated to UpsertBrand so the un-trash logic (and its
     * BrandRestored audit event) stays in one place (BUG-001 + BUG-002).
     */
    public function restore(User $actor, Brand $brand): Brand
    {
        return $this->upsert->restore($actor, $brand);
    }

    /**
     * Permanently delete an UNUSED brand from MySQL, freeing its UNIQUE slug for reuse.
     *
     * Refuses while any product (live or soft-deleted) references the brand — those
     * rows would be orphaned and their order/inventory/finance trail broken. The
     * dependent count is returned so the admin is told exactly what blocks the purge.
     */
    public function purge(User $actor, Brand $brand): void
    {
        $blocking = [
            'products' => Product::withTrashed()->where('brand_id', $brand->id)->count(),
        ];

        if ($blocking['products'] > 0) {
            throw new ApiException(409, 'BRAND_PURGE_BLOCKED', __('catalog.errors.BRAND_PURGE_BLOCKED'), $blocking);
        }

        $id = (string) $brand->id;
        $name = $brand->name;

        DB::transaction(function () use ($actor, $brand, $id, $name): void {
            // Physical delete: brand_translations cascade, the UNIQUE slug is released.
            $brand->forceDelete();

            $this->emit(
                $this->request,
                AuditEvent::BrandPurged,
                'brand.changed',
                'brand',
                $id,
                [$id],
                $actor,
                hint: ['name' => $name],
                changedFields: ['purged'],
                auditMeta: ['name' => $name],
                adminOnly: true,
            );
        });

        $this->cache->forgetFamily('brand');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');
    }

    /**
     * Flip the storefront-visibility flags. A null dimension is left untouched; a
     * publish also forces the brand active so it is genuinely visible (the
     * published() scope requires both flags), while deactivation hides it outright.
     */
    private function setVisibility(
        User $actor,
        Brand $brand,
        ?bool $isActive,
        ?bool $isPublished,
        AuditEvent $audit,
        ?int $expectedVersion,
    ): Brand {
        $result = DB::transaction(function () use ($actor, $brand, $isActive, $isPublished, $audit, $expectedVersion): Brand {
            $this->guardVersion((int) $brand->version, $expectedVersion);

            $changed = [];
            if ($isActive !== null && $brand->is_active !== $isActive) {
                $brand->is_active = $isActive;
                $changed[] = 'is_active';
            }
            if ($isPublished !== null && $brand->is_published !== $isPublished) {
                $brand->is_published = $isPublished;
                $changed[] = 'is_published';
            }
            if ($isPublished === true && $brand->published_at === null) {
                $brand->published_at = Carbon::now();
                $changed[] = 'published_at';
            }

            $brand->save();
            $this->bumpVersion($brand);

            $this->emit(
                $this->request,
                $audit,
                'brand.changed',
                'brand',
                (string) $brand->id,
                [(string) $brand->id],
                $actor,
                hint: ['slug' => $brand->slug, 'name' => $brand->name],
                changedFields: $changed === [] ? ['status'] : $changed,
                auditMeta: ['name' => $brand->name],
                version: (int) $brand->version,
                adminOnly: ! $brand->is_published,
            );

            return $brand->refresh();
        });

        $this->cache->forgetFamily('brand');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');

        return $result;
    }

    private function archive(User $actor, Brand $brand, ?int $expectedVersion): Brand
    {
        $result = DB::transaction(function () use ($actor, $brand, $expectedVersion): Brand {
            $this->guardVersion((int) $brand->version, $expectedVersion);

            // Soft delete: reversible, keeps the row (and its slug reservation) so a
            // restore can never collide with the UNIQUE index.
            $brand->delete();
            $this->bumpVersion($brand);

            $this->emit(
                $this->request,
                AuditEvent::BrandArchived,
                'brand.changed',
                'brand',
                (string) $brand->id,
                [(string) $brand->id],
                $actor,
                hint: ['slug' => $brand->slug, 'name' => $brand->name],
                changedFields: ['deleted_at'],
                auditMeta: ['name' => $brand->name],
                version: (int) $brand->version,
                adminOnly: true,
            );

            return $brand->refresh();
        });

        $this->cache->forgetFamily('brand');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');

        return $result;
    }
}
