<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Actions\Catalog\Concerns\ResolvesReservedIdentifiers;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Brand;
use App\Models\User;
use App\Support\CatalogCache;
use App\Support\Slug;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Create / update a manufacturer brand (V3 §06).
 *
 * `name` is a proper noun (never translated) and duplicate manufacturers are
 * refused on a case/whitespace-normalised match. country / website are operator
 * supplied verified facts — nothing is invented; a blank stays blank. Descriptions
 * live in brand_translations with AR/RU parity.
 *
 * BUG-001: `brands.slug` is UNIQUE but the row is soft-deleting, so uniqueness has
 * to be resolved against archived records too. An operator-supplied slug is never
 * silently renamed — a clash (live or archived) is a 409 that names the owner and
 * says whether it can be restored. Only a derived slug may be suffixed, and only
 * against live rows.
 */
final class UpsertBrand
{
    use RecordsCatalogMutation;
    use ResolvesReservedIdentifiers;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, ?Brand $brand, array $input): Brand
    {
        $isCreate = $brand === null;

        $result = DB::transaction(function () use ($actor, $brand, $input, $isCreate): Brand {
            $name = trim((string) ($input['name'] ?? $brand?->name ?? ''));
            if ($name !== '') {
                $this->assertUniqueName($name, $brand?->id);
            }

            if (! $isCreate) {
                $this->guardVersion((int) $brand->version, $input['expectedVersion'] ?? null);
            }

            // Absent vs explicitly-null matters (BUG-001 follow-on): an update that
            // omits `slug` keeps the current one, an explicit null re-derives it.
            $explicitSlug = array_key_exists('slug', $input) && $input['slug'] !== null
                ? (string) $input['slug']
                : ($isCreate ? null : $brand->slug);

            $slug = $this->resolveSlug($explicitSlug, $name, $brand?->id);

            $attrs = [
                'name' => $name,
                'slug' => $slug,
                'sort_order' => (int) ($input['order'] ?? $brand?->sort_order ?? 0),
                'is_active' => (bool) ($input['isActive'] ?? $brand?->is_active ?? true),
                'is_published' => (bool) ($input['isPublished'] ?? $brand?->is_published ?? false),
            ];
            foreach (['logo', 'country', 'website'] as $opt) {
                if (array_key_exists($opt, $input)) {
                    $attrs[$opt] = $input[$opt];
                }
            }

            if ($isCreate) {
                $brand = Brand::query()->create($attrs);
            } else {
                $brand->forceFill($attrs)->save();
                $this->bumpVersion($brand);
            }

            if ($brand->is_published && $brand->published_at === null) {
                $brand->forceFill(['published_at' => Carbon::now()])->save();
            }

            $brand->setTranslations($this->translationMap($input));

            $this->emit(
                $this->request,
                $isCreate ? AuditEvent::BrandCreated : AuditEvent::BrandUpdated,
                $isCreate ? 'brand.created' : 'brand.changed',
                'brand',
                (string) $brand->id,
                [(string) $brand->id],
                $actor,
                hint: ['slug' => $brand->slug, 'name' => $brand->name],
                changedFields: array_keys($attrs),
                auditMeta: ['name' => $brand->name],
                version: (int) $brand->version,
                adminOnly: ! $brand->is_published,
            );

            return $brand->refresh();
        });

        $this->cache->forgetFamily('brand');
        $this->cache->forgetFamily('filters');

        return $result;
    }

    private function assertUniqueName(string $name, ?int $ignoreId): void
    {
        $this->assertNormalisedNameFree(
            Brand::class,
            $name,
            'name',
            'BRAND_NAME_TAKEN',
            $ignoreId,
            ['id', 'name', 'slug', 'is_published', 'is_active', 'deleted_at'],
            ['slug' => 'slug', 'is_published' => 'isPublished', 'is_active' => 'isActive'],
        );
    }

    /**
     * Operator-typed slug → hard uniqueness contract over live AND archived rows;
     * derived slug → collision-suffixed against live rows, then re-checked against
     * the archived ones so the INSERT below can never hit the UNIQUE index.
     */
    private function resolveSlug(?string $explicit, string $name, ?int $ignoreId): string
    {
        // BrandRequest already validated the `^[a-z0-9]+(?:-[a-z0-9]+)*$` shape, so an
        // explicit slug is taken verbatim: normalising it here would silently rewrite
        // what the operator typed.
        $slug = $explicit ?? $this->uniqueSlug(Slug::make(null, [$name], 'brand'), $ignoreId);

        $this->assertIdentifierFree(Brand::class, 'slug', $slug, 'slug', 'SLUG_TAKEN', $ignoreId, [
            'name' => 'name',
            'is_published' => 'isPublished',
            'is_active' => 'isActive',
        ]);

        return $slug;
    }

    private function uniqueSlug(string $base, ?int $ignoreId): string
    {
        $slug = $base;
        $i = 1;
        while (Brand::query()->where('slug', $slug)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $slug = $base.'-'.++$i;
        }

        return $slug;
    }

    /**
     * Bring an archived (soft-deleted) brand back into the directory (BUG-001).
     *
     * Un-trashing only: the record returns with the visibility it had before it was
     * archived, because publishing something an operator withdrew is a separate
     * decision. The slug is already free by definition (the row owns it), so no
     * identifier can be lost and no duplicate is created.
     */
    public function restore(User $actor, Brand $brand): Brand
    {
        if (! $brand->trashed()) {
            throw new ApiException(422, 'NOT_ARCHIVED', __('catalog.errors.NOT_ARCHIVED'));
        }

        $result = DB::transaction(function () use ($actor, $brand): Brand {
            $brand->restore();
            $this->bumpVersion($brand);

            $this->emit(
                $this->request,
                AuditEvent::BrandRestored,
                'brand.changed',
                'brand',
                (string) $brand->id,
                [(string) $brand->id],
                $actor,
                hint: ['slug' => $brand->slug, 'name' => $brand->name],
                changedFields: ['deleted_at'],
                auditMeta: ['name' => $brand->name],
                version: (int) $brand->version,
                adminOnly: ! $brand->is_published,
            );

            return $brand->refresh();
        });

        $this->cache->forgetFamily('brand');
        $this->cache->forgetFamily('filters');

        return $result;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, array<string, string|null>>
     */
    private function translationMap(array $input): array
    {
        $map = [];
        foreach (['description', 'seo_title', 'seo_description', 'seo_keywords'] as $field) {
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
