<?php

namespace App\Services\Catalog;

use App\Enums\AttributeType;
use App\Models\AttributeDefinition;
use App\Models\Product;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Catalog query engine (V3 §14 / §16 / §§17 / §18).
 *
 * Builds a single, N+1-free Eloquent query for the public storefront and the
 * admin directory. Search prioritizes exact SKU / manufacturer-model matches,
 * then falls back to LIKE on the localized name/brand/category (§16). Attribute
 * filters route to the correct typed column (§09) so MySQL uses the composite
 * indexes rather than a parsed blob. Sorting is deterministic with a stable
 * secondary key (§18); featured is kept distinct from best-selling and no
 * unavailable sort is exposed.
 */
final class CatalogQueryService
{
    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(array $filters, bool $publishedOnly = true, ?int $perPage = null): LengthAwarePaginator
    {
        $query = $this->base($filters, $publishedOnly);
        $this->applySort($query, (string) ($filters['sort'] ?? 'relevance'), (string) ($filters['q'] ?? ''));

        $perPage = $perPage ?? (int) config('lumex.catalog.per_page', 24);
        $query->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants']);

        return $query->paginate($perPage)->withQueryString();
    }

    /** @param  array<string, mixed>  $filters */
    public function count(array $filters, bool $publishedOnly = true): int
    {
        return $this->base($filters, $publishedOnly)->count();
    }

    /**
     * Resolve a product by slug OR sku OR numeric id (public identifier, §08).
     */
    public function resolveIdentifier(string $identifier, bool $publishedOnly = true): ?Product
    {
        $query = Product::query()
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'attributeValues.attribute.translations', 'attributeValues.option.translations', ]);

        if ($publishedOnly) {
            $query->published();
        }

        $match = ctype_digit($identifier) ? $query->where('id', (int) $identifier) : null;
        $product = $match?->first();

        return $product
            ?? ($query->where('slug', $identifier)->orWhere('sku', $identifier)->first());
    }

    /** @param  array<string, mixed>  $filters */
    private function base(array $filters, bool $publishedOnly): Builder
    {
        $query = Product::query();
        if ($publishedOnly) {
            $query->published();
        }

        if (! empty($filters['categoryId'])) {
            $ids = $this->categorySubtree((int) $filters['categoryId']);
            $query->whereIn('category_id', $ids);
        }

        if (! empty($filters['brandId'])) {
            $query->whereIn('brand_id', array_map('intval', (array) $filters['brandId']));
        }

        if (isset($filters['featured']) && $filters['featured'] !== null && $filters['featured'] !== '') {
            $query->where('is_featured', filter_var($filters['featured'], FILTER_VALIDATE_BOOLEAN));
        }

        // Price bounds arrive in AMD major units; convert to luma for the integer column.
        if (isset($filters['minPrice']) && is_numeric($filters['minPrice'])) {
            $query->where('base_price_minor', '>=', (int) round((float) $filters['minPrice'] * 100));
        }
        if (isset($filters['maxPrice']) && is_numeric($filters['maxPrice'])) {
            $query->where('base_price_minor', '<=', (int) round((float) $filters['maxPrice'] * 100));
        }

        if (! empty($filters['q'])) {
            $this->applySearch($query, (string) $filters['q']);
        }

        if (! empty($filters['attributes']) && is_array($filters['attributes'])) {
            $this->applyAttributeFilters($query, $filters['attributes']);
        }

        return $query;
    }

    private function applySearch(Builder $query, string $term): void
    {
        $like = '%'.addcslashes($term, '%_\\').'%';

        // Exact SKU / model matches win via the ORDER BY relevance tiebreak; the
        // WHERE only needs to be inclusive. Unicode-safe LIKE on the translations
        // table covers Armenian + Russian names (§16).
        $query->where(function (Builder $q) use ($term, $like): void {
            $q->where('sku', $term)
                ->orWhere('manufacturer_model', $term)
                ->orWhere('sku', 'like', $like)
                ->orWhere('manufacturer_model', 'like', $like)
                ->orWhereHas('translations', fn (Builder $t) => $t->where('name', 'like', $like));
        });
    }

    /** @param  array<string, mixed>  $attributes */
    private function applyAttributeFilters(Builder $query, array $attributes): void
    {
        foreach ($attributes as $code => $value) {
            $def = AttributeDefinition::query()->where('code', $code)->first();
            if ($def === null) {
                continue;
            }

            $query->whereHas('attributeValues', function (Builder $av) use ($def, $value): void {
                $av->where('attribute_definition_id', $def->id);
                switch ($def->type) {
                    case AttributeType::Select:
                        $av->whereHas('option', fn (Builder $o) => $o->where('value', (string) $value));
                        break;
                    case AttributeType::MultiSelect:
                        $vals = (array) $value;
                        $av->where(function (Builder $inner) use ($vals): void {
                            foreach ($vals as $v) {
                                $inner->orWhereJsonContains('value_multi', (string) $v)
                                    ->orWhereJsonContains('value_multi', is_numeric($v) ? (int) $v : $v);
                            }
                        });
                        break;
                    case AttributeType::Integer:
                    case AttributeType::Decimal:
                    case AttributeType::Measurement:
                        if (is_array($value)) {
                            if (isset($value['min'])) {
                                $av->where('value_number', '>=', (float) $value['min']);
                            }
                            if (isset($value['max'])) {
                                $av->where('value_number', '<=', (float) $value['max']);
                            }
                        } else {
                            $av->where('value_number', (float) $value);
                        }
                        break;
                    case AttributeType::Boolean:
                        $av->where('value_bool', filter_var($value, FILTER_VALIDATE_BOOLEAN));
                        break;
                    default:
                        $av->where('value_text', 'like', '%'.addcslashes((string) $value, '%_\\').'%');
                }
            });
        }
    }

    private function applySort(Builder $query, string $sort, string $term): void
    {
        // Deterministic secondary key (id) so pagination never skips/duplicates.
        match ($sort) {
            'price_asc' => $query->orderBy('base_price_minor')->orderBy('id'),
            'price_desc' => $query->orderByDesc('base_price_minor')->orderBy('id'),
            'newest' => $query->orderByDesc('published_at')->orderByDesc('id'),
            'featured' => $query->orderByDesc('is_featured')->orderBy('sort_order')->orderByDesc('id'),
            default => $term !== ''
                // Relevance: exact SKU (3) > exact manufacturer model (2) > other match (1).
                // Deterministic across engines and free of full-text infra (§16).
                ? $query->orderByRaw(
                    'CASE WHEN sku = ? THEN 3 WHEN manufacturer_model = ? THEN 2 ELSE 1 END DESC, id DESC',
                    [$term, $term],
                )
                : $query->orderBy('sort_order')->orderByDesc('published_at')->orderByDesc('id'),
        };
    }

    /**
     * Category subtree ids (self + descendants) via an iterative walk, avoiding
     * recursive-CTE portability issues between MySQL 8.4 and the SQLite test
     * harness. Depth is bounded by MAX_DEPTH so the loop is cheap.
     *
     * @return list<int>
     */
    public function categorySubtree(int $rootId): array
    {
        $ids = [$rootId];
        $frontier = [$rootId];
        $guard = 0;
        while ($frontier !== [] && $guard++ < (int) config('lumex.catalog.max_depth', 4) + 2) {
            $children = DB::table('categories')->whereIn('parent_id', $frontier)->pluck('id')->all();
            $children = array_values(array_diff(array_map('intval', $children), $ids));
            if ($children === []) {
                break;
            }
            $ids = array_merge($ids, $children);
            $frontier = $children;
        }

        return $ids;
    }
}
