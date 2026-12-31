<?php

namespace App\Services\Catalog;

use App\Enums\AttributeType;
use App\Enums\PromotionStatus;
use App\Models\AttributeDefinition;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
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
        $this->applySort(
            $query,
            (string) ($filters['sort'] ?? 'relevance'),
            (string) ($filters['q'] ?? ''),
            (string) ($filters['locale'] ?? 'hy'),
        );

        $perPage = $perPage ?? (int) config('lumex.catalog.per_page', 24);
        // `attributeValues` carries the typed specs the storefront renders on cards
        // and counts in the sidebar facets; without it every list projection would
        // answer an empty `specs` while the detail route answered real ones.
        $query->with([
            'category:id,slug',
            'brand:id,slug,name',
            'translations',
            'images',
            'variants',
            'attributeValues.attribute.translations',
            'attributeValues.option.translations',
        ])->withReviewStats();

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
                'attributeValues.attribute.translations', 'attributeValues.option.translations', ])
            ->withReviewStats();

        if ($publishedOnly) {
            $query->published();
        }

        $match = ctype_digit($identifier) ? $query->where('id', (int) $identifier) : null;
        $product = $match?->first();

        return $product
            ?? ($query->where('slug', $identifier)->orWhere('sku', $identifier)->first());
    }

    /**
     * Resolve an identifier that no longer belongs to a live product to the family and
     * the exact variant it was converted into (§5 URL continuity).
     *
     * A converted product row is archived, never deleted, so its slug stays reserved
     * and every bookmarked, printed or indexed URL has to land on a sellable again. The
     * answer is the parent record plus that variant — exactly the pair the storefront
     * already uses for a variant card (`/product/{slug}?variant={id}`), so no second
     * route or competing projection is introduced.
     *
     * @return array{product: Product, variant: ProductVariant}|null
     */
    public function resolveConvertedIdentifier(string $identifier): ?array
    {
        $retired = Product::withTrashed()
            ->when(
                ctype_digit($identifier),
                fn (Builder $q) => $q->where('id', (int) $identifier),
                fn (Builder $q) => $q->where(fn (mixed $w) => $w->where('slug', $identifier)->orWhere('sku', $identifier)),
            )
            ->first();

        if ($retired === null) {
            return null;
        }

        $variant = ProductVariant::query()
            ->where('origin_product_id', $retired->id)
            ->where('is_active', true)
            ->orderBy('id')
            ->first();

        if ($variant === null) {
            return null;
        }

        // The family itself must still be publicly reachable; resolveIdentifier is the
        // one authority for that and brings the eager-loaded projection with it.
        $parent = $this->resolveIdentifier((string) $variant->product_id);

        return $parent === null ? null : ['product' => $parent, 'variant' => $variant];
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

        // The storefront selects several categories at once and expands a parent
        // into its children before querying (CatalogBrowser), so the union of the
        // selected subtrees is what actually narrows the list.
        if (! empty($filters['categoryIds']) && is_array($filters['categoryIds'])) {
            $ids = [];
            foreach ($filters['categoryIds'] as $rootId) {
                foreach ($this->categorySubtree((int) $rootId) as $id) {
                    $ids[$id] = true;
                }
            }
            $query->whereIn('category_id', array_keys($ids));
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

        // "In stock" is a question about real balances, not a column: an active
        // warehouse holding more on hand than reserved is what makes a product
        // buyable today. Nothing is inferred from a status flag (§21).
        if (isset($filters['inStock']) && filter_var($filters['inStock'], FILTER_VALIDATE_BOOLEAN)) {
            $this->applySellableStock($query);
        }

        // "Discounted" means an active promotion window actually covers this
        // product right now, through a product, variant, category or brand
        // target and without an explicit exclusion — the same reach the pricing
        // engine gives it, so the filter can never show a product the cart would
        // not discount.
        if (isset($filters['discounted']) && filter_var($filters['discounted'], FILTER_VALIDATE_BOOLEAN)) {
            $this->applyDiscounted($query);
        }

        if (! empty($filters['attributes']) && is_array($filters['attributes'])) {
            $this->applyAttributeFilters($query, $filters['attributes']);
        }

        // The storefront sidebar filters by the *rendered* spec pair it shows on
        // the card (`label::value` in Armenian), because ProductSpec carries no
        // attribute code. Matching the same pair here keeps that visible control
        // honest instead of silently returning an unfiltered list.
        if (! empty($filters['specKeys']) && is_array($filters['specKeys'])) {
            $this->applySpecKeys($query, $filters['specKeys']);
        }

        return $query;
    }

    /**
     * Match `"attribute label::value"` pairs against typed attribute values.
     *
     * A pair qualifies when a value on the product belongs to an attribute whose
     * Armenian label is the key, and the value itself renders as the pair's value
     * — through an option label, free text, or a number. Values that match nothing
     * simply narrow the result further; no pair is ever treated as "match all".
     *
     * @param  list<mixed>  $specKeys
     */
    private function applySpecKeys(Builder $query, array $specKeys): void
    {
        $pairs = [];
        foreach ($specKeys as $raw) {
            $raw = trim((string) $raw);
            if ($raw === '' || ! str_contains($raw, '::')) {
                continue;
            }
            [$key, $value] = explode('::', $raw, 2);
            $key = trim($key);
            $value = trim($value);
            if ($key === '' || $value === '') {
                continue;
            }
            $pairs[] = ['key' => $key, 'value' => $value];
        }

        if ($pairs === []) {
            return;
        }

        $query->where(function (Builder $outer) use ($pairs): void {
            foreach ($pairs as $pair) {
                $outer->orWhere(function (Builder $q) use ($pair): void {
                    $q->whereHas('attributeValues', function (Builder $av) use ($pair): void {
                        $av->whereHas(
                            'attribute',
                            fn (Builder $a) => $a->whereHas(
                                'translations',
                                fn (Builder $t) => $t->where('locale', 'hy')->where('label', $pair['key']),
                            ),
                        );
                        $av->where(function (Builder $v) use ($pair): void {
                            $v->whereHas(
                                'option',
                                fn (Builder $o) => $o->whereHas(
                                    'translations',
                                    fn (Builder $t) => $t->where('locale', 'hy')->where('label', $pair['value']),
                                ),
                            )
                                ->orWhere('value_text', $pair['value'])
                                ->orWhere(
                                    'value_number',
                                    is_numeric($pair['value']) ? (float) $pair['value'] : $pair['value'],
                                );
                        });
                    });
                });
            }
        });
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

    /**
     * Products with at least one sellable unit in the logical stock warehouse.
     *
     * Public and shared: the admin directory answers the same question about the
     * same balances, so the predicate lives here once ("no duplicate logic").
     */
    public function applySellableStock(Builder $query): void
    {
        $logicalId = $this->logicalWarehouseId();
        $query->whereExists(function ($q) use ($logicalId): void {
            $q->select(DB::raw(1))
                ->from('inventory_balances as ib')
                ->whereColumn('ib.product_id', 'products.id')
                ->where('ib.warehouse_id', $logicalId)
                ->whereColumn('ib.on_hand_qty', '>', 'ib.reserved_qty');
        });
    }

    /**
     * Products an active, non-excluded promotion window currently reaches.
     *
     * Shared with the admin directory so the "discounted" chip and the promotion
     * engine can never disagree about which products are on offer.
     */
    public function applyDiscounted(Builder $query): void
    {
        $at = now();

        // A category target covers its whole branch (§05), which is exactly how
        // the pricing engine scopes it: matching only the product's own
        // category_id would hide discounted subcategory products from the
        // "discounted" predicate while the engine still charges them the sale
        // price (competing definitions of "this category").
        $categoryRoots = array_values(array_map(
            'intval',
            DB::table('promotion_targets')
                ->join('promotions as p', 'p.id', '=', 'promotion_targets.promotion_id')
                ->where('p.status', PromotionStatus::Active->value)
                ->whereNull('p.deleted_at')
                ->where('promotion_targets.target_type', 'category')
                ->where('promotion_targets.is_exclusion', false)
                ->where(fn ($w) => $w->whereNull('p.starts_at')->orWhere('p.starts_at', '<=', $at))
                ->where(fn ($w) => $w->whereNull('p.ends_at')->orWhere('p.ends_at', '>', $at))
                ->pluck('promotion_targets.target_id')
                ->all(),
        ));

        $coveredCategories = $categoryRoots === [] ? [] : Category::subtreeIds($categoryRoots);

        $query->whereExists(function ($q) use ($at, $categoryRoots, $coveredCategories): void {
            $q->select(DB::raw(1))
                ->from('promotion_targets as pt')
                ->join('promotions as p', 'p.id', '=', 'pt.promotion_id')
                ->where('p.status', PromotionStatus::Active->value)
                ->whereNull('p.deleted_at')
                ->where('pt.is_exclusion', false)
                ->where(fn ($w) => $w->whereNull('p.starts_at')->orWhere('p.starts_at', '<=', $at))
                ->where(fn ($w) => $w->whereNull('p.ends_at')->orWhere('p.ends_at', '>', $at))
                ->where(function ($w) use ($categoryRoots, $coveredCategories): void {
                    $w->where(fn ($x) => $x->where('pt.target_type', 'product')
                        ->whereColumn('pt.target_id', 'products.id'))
                        ->orWhere(fn ($x) => $x->where('pt.target_type', 'category')
                            ->whereIn('pt.target_id', $categoryRoots)
                            ->whereIn('products.category_id', $coveredCategories))
                        ->orWhere(fn ($x) => $x->where('pt.target_type', 'brand')
                            ->whereNotNull('products.brand_id')
                            ->whereColumn('pt.target_id', 'products.brand_id'))
                        ->orWhere(fn ($x) => $x->where('pt.target_type', 'variant')
                            ->whereIn('pt.target_id', fn ($sub) => $sub
                                ->select('id')
                                ->from('product_variants')
                                ->whereColumn('product_variants.product_id', 'products.id')));
                });
        });
    }

    private function applySort(Builder $query, string $sort, string $term, string $locale = 'hy'): void
    {
        // Deterministic secondary key (id) so pagination never skips/duplicates.
        match ($sort) {
            'price_asc' => $query->orderBy('base_price_minor')->orderBy('id'),
            'price_desc' => $query->orderByDesc('base_price_minor')->orderBy('id'),
            'newest' => $query->orderByDesc('published_at')->orderByDesc('id'),
            'featured' => $query->orderByDesc('is_featured')->orderBy('sort_order')->orderByDesc('id'),
            // Localized names live in product_translations; a correlated scalar
            // keeps the sort locale-aware without joining (which would multiply
            // rows and break the paginator's count).
            'name' => $query->orderByRaw(
                '(SELECT pt.name FROM product_translations pt WHERE pt.product_id = products.id AND pt.locale = ? LIMIT 1)',
                [$locale],
            )->orderBy('id'),
            // "Fastest first" means what it can honestly mean without a delivery
            // engine pass over the whole catalog: everything sellable today before
            // everything that has to be sourced. Derived from real balances, and
            // identical in spirit to the storefront's own ready/delayed split.
            'delivery_asc' => $query
                ->orderByRaw(
                    '(CASE WHEN EXISTS (SELECT 1 FROM inventory_balances ib WHERE ib.product_id = products.id AND ib.warehouse_id = ? AND ib.on_hand_qty > ib.reserved_qty) THEN 0 ELSE 1 END)',
                    [$this->logicalWarehouseId()],
                )
                ->orderBy('id'),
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
     * Stock-level filter for the admin directory: `out` means nothing is
     * sellable today, `low` means something is sellable but has reached the
     * balance's own reorder / minimum threshold. Both read real balances — no
     * level is inferred from a status flag.
     */
    public function applyStockLevel(Builder $query, string $level): void
    {
        if ($level === 'out') {
            $this->applyNoSellableStock($query);

            return;
        }

        if ($level === 'low') {
            $logicalId = $this->logicalWarehouseId();
            $query->whereExists(function ($q) use ($logicalId): void {
                $q->select(DB::raw(1))
                    ->from('inventory_balances as ib')
                    ->whereColumn('ib.product_id', 'products.id')
                    ->where('ib.warehouse_id', $logicalId)
                    ->whereColumn('ib.on_hand_qty', '>', 'ib.reserved_qty')
                    ->whereRaw(
                        '(ib.on_hand_qty - ib.reserved_qty) <= COALESCE(ib.reorder_qty, ib.min_stock_qty)',
                    )
                    ->whereNotNull(DB::raw('COALESCE(ib.reorder_qty, ib.min_stock_qty)'));
            });
        }
    }

    /** The exact complement of {@see applySellableStock}. */
    private function applyNoSellableStock(Builder $query): void
    {
        // `whereDoesntExist` does not exist on the query builder — PHP would
        // swallow it as a dynamic `where('doesnt_exist', $closure)` and emit an
        // unresolvable column. The real negated form is `whereNotExists`.
        $logicalId = $this->logicalWarehouseId();
        $query->whereNotExists(function ($q) use ($logicalId): void {
            $q->select(DB::raw(1))
                ->from('inventory_balances as ib')
                ->whereColumn('ib.product_id', 'products.id')
                ->where('ib.warehouse_id', $logicalId)
                ->whereColumn('ib.on_hand_qty', '>', 'ib.reserved_qty');
        });
    }

    /** The single logical stock warehouse id (Phase 02), cached per request. */
    private ?int $logicalWarehouseId = null;

    private function logicalWarehouseId(): int
    {
        return $this->logicalWarehouseId ??= (int) DB::table('warehouses')
            ->where('code', (string) config('lumex.inventory.logical_warehouse_code', 'LUMEX-STOCK'))
            ->value('id');
    }

    /**
     * Category subtree ids (self + descendants) via an iterative walk, avoiding
     * recursive-CTE portability issues between MySQL 8.4 and the SQLite test
     * harness. Depth is bounded by MAX_DEPTH so the loop is cheap.
     *
     * Delegates to {@link Category::subtreeIds()} so the catalog listing, the
     * discount predicate and the promotion engine share one definition.
     *
     * @return list<int>
     */
    public function categorySubtree(int $rootId): array
    {
        return Category::subtreeIds([$rootId]);
    }
}
