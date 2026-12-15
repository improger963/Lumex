<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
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
 */
final class UpsertBrand
{
    use RecordsCatalogMutation;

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

            $slug = $this->uniqueSlug(Slug::make($input['slug'] ?? null, [$name], 'brand'), $brand?->id);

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
        $needle = mb_strtolower(preg_replace('/\s+/u', ' ', $name));
        $clash = Brand::query()
            ->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->get(['id', 'name'])
            ->first(fn (Brand $b) => mb_strtolower(preg_replace('/\s+/u', ' ', $b->name)) === $needle);
        if ($clash !== null) {
            throw new ApiException(409, 'CONFLICT', __('catalog.errors.SLUG_TAKEN'));
        }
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
