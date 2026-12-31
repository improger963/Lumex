<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Actions\Catalog\Concerns\ResolvesReservedIdentifiers;
use App\Enums\AuditEvent;
use App\Enums\ProductStatus;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\CategoryAttribute;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\AttributeValueResolver;
use App\Support\CatalogCache;
use App\Support\Slug;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Create / update a product (V3 §07–§09).
 *
 * Owns the product write path: identifier uniqueness (§08), confidential cost
 * gating (§07 — only products.costPrice holders may set it), typed attribute
 * routing through AttributeValueResolver with category-specific validation (§09)
 * and the publish-completeness gate that lets incomplete work stay a draft.
 *
 * Status changes here are limited to what an edit may carry; dedicated
 * publish/archive flows live in SetProductStatus.
 *
 * BUG-001 (same class as brands/categories): `sku` and `slug` are UNIQUE but rows
 * are soft-deleting, so uniqueness must resolve against archived rows too, and an
 * operator-typed slug is refused rather than silently renamed.
 */
final class UpsertProduct
{
    use RecordsCatalogMutation;
    use ResolvesReservedIdentifiers;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly AttributeValueResolver $resolver,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, ?Product $product, array $input): Product
    {
        $isCreate = $product === null;
        $maySeeCost = $actor->canPermission('products.costPrice');

        $result = DB::transaction(function () use ($actor, $product, $input, $isCreate, $maySeeCost): Product {
            $sku = trim((string) ($input['sku'] ?? $product?->sku ?? ''));
            if ($sku === '') {
                throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.SKU_TAKEN'));
            }
            // BUG-001: products_sku_unique also covers soft-deleted rows — checking the
            // default scope only made an archived SKU look free, then 500 on insert.
            $this->assertIdentifierFree(Product::class, 'sku', $sku, 'sku', 'SKU_TAKEN', $product?->id, [
                'slug' => 'slug',
            ]);
            // Sellable identity is shared across families: a variant already answering
            // to this article number would make the new product indistinguishable from
            // it to `SellableItems::resolveBySku()`, scanning and imports.
            if (ProductVariant::query()->where('sku', $sku)->exists()) {
                throw new ApiException(409, 'SKU_TAKEN', __('catalog.errors.SKU_TAKEN'));
            }

            if (! $isCreate) {
                $this->guardVersion((int) $product->version, $input['expectedVersion'] ?? null);
            }

            // Slug handling:
            //   • Create: use explicit slug from input; fall back to SKU-derived.
            //   • Update with slug absent from payload: preserve existing slug.
            //   • Update with slug explicitly null: regenerate from SKU.
            $slugSeed = $isCreate
                ? ($input['slug'] ?? null)
                : (array_key_exists('slug', $input) ? ($input['slug'] ?? null) : $product?->slug);

            $slug = $this->resolveSlug(
                is_string($slugSeed) && $slugSeed !== '' ? $slugSeed : null,
                [$sku, $input['name']['hy'] ?? null, $input['manufacturerModel'] ?? null],
                $product?->id,
            );

            $categoryId = array_key_exists('categoryId', $input)
                ? ($input['categoryId'] !== null ? (int) $input['categoryId'] : null)
                : $product?->category_id;
            $status = isset($input['status']) ? ProductStatus::from($input['status']) : ($product?->status ?? ProductStatus::Draft);

            $attrs = [
                'sku' => $sku,
                'slug' => $slug,
                'category_id' => $categoryId,
                'brand_id' => array_key_exists('brandId', $input) ? ($input['brandId'] !== null ? (int) $input['brandId'] : null) : $product?->brand_id,
                'manufacturer_model' => $input['manufacturerModel'] ?? $product?->manufacturer_model,
                'unit' => $input['unit'] ?? $product?->unit ?? 'pcs',
                'base_price_minor' => $this->resolvePrice($input, $product),
                'is_featured' => (bool) ($input['isFeatured'] ?? $product?->is_featured ?? false),
                'sort_order' => (int) ($input['order'] ?? $product?->sort_order ?? 0),
                'status' => $status,
                'updated_by' => $actor->id,
            ];
            foreach (['barcode', 'gtin'] as $opt) {
                if (array_key_exists($opt, $input)) {
                    $attrs[$opt] = $input[$opt];
                }
            }
            // Commercial availability/delivery settings (BUG-015). Physical stock
            // is never accepted here: it is owned by the inventory engine.
            if (array_key_exists('availabilityType', $input)) {
                $attrs['availability_type'] = $input['availabilityType'] !== null && $input['availabilityType'] !== ''
                    ? (string) $input['availabilityType']
                    : null;
            }
            if (array_key_exists('leadTimeDays', $input)) {
                $lead = $input['leadTimeDays'];
                if (is_array($lead) && isset($lead['min'], $lead['max'])) {
                    $min = (int) $lead['min'];
                    $max = (int) $lead['max'];
                    if ($min < 0 || $max < 0 || $min > $max || $max > 365) {
                        throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => 'leadTimeDays']), [
                            'errors' => ['leadTimeDays.min' => [__('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => 'leadTimeDays'])]],
                        ]);
                    }
                    $attrs['lead_time_days_min'] = $min;
                    $attrs['lead_time_days_max'] = $max;
                } else {
                    $attrs['lead_time_days_min'] = null;
                    $attrs['lead_time_days_max'] = null;
                }
            }
            if (array_key_exists('handlingDays', $input)) {
                $attrs['handling_days'] = $input['handlingDays'] !== null ? (int) $input['handlingDays'] : null;
            }
            if (array_key_exists('pickupReady', $input)) {
                $attrs['pickup_ready'] = $input['pickupReady'] !== null ? (bool) $input['pickupReady'] : null;
            }
            foreach (['package', 'dimensions'] as $json) {
                if (array_key_exists($json, $input)) {
                    $attrs[$json] = $input[$json];
                }
            }
            // Confidential: only a products.costPrice holder may set it (§07).
            if ($maySeeCost && array_key_exists('costPrice', $input)) {
                $attrs['cost_price_minor'] = $this->toMinor($input['costPrice']);
            }

            if ($isCreate) {
                $attrs['created_by'] = $actor->id;
                $product = Product::query()->create($attrs);
            } else {
                $product->forceFill($attrs)->save();
                $this->bumpVersion($product);
            }

            // Typed attribute values (§09). Patch semantics: only the codes sent
            // in this request are touched, so saved values survive sparse edits
            // and category changes. Removing an incompatible value is an explicit
            // client action (null/empty value), never a silent side effect.
            $requiredCodes = $this->requiredCodes($categoryId);
            if (array_key_exists('attributes', $input) && is_array($input['attributes'])) {
                $attributeInput = $input['attributes'];
                $definitions = $this->definitionsForCodes(array_keys($attributeInput));
                foreach (array_keys($attributeInput) as $code) {
                    if (! isset($definitions[$code])) {
                        throw new ApiException(422, 'UNKNOWN_ATTRIBUTE', __('catalog.errors.UNKNOWN_ATTRIBUTE'), ['attributeCode' => $code]);
                    }
                }
                $this->resolver->replaceForProduct((int) $product->id, $attributeInput, $definitions);
                $product->unsetRelation('attributeValues');
            }

            $product->setTranslations($this->translationMap($input));

            if ($status === ProductStatus::Published) {
                $this->assertPublishable($product, $requiredCodes);
                if ($product->published_at === null) {
                    $product->forceFill(['published_at' => Carbon::now()])->save();
                }
            }

            $this->emit(
                $this->request,
                $isCreate ? AuditEvent::ProductCreated : AuditEvent::ProductUpdated,
                $isCreate ? 'product.created' : 'product.changed',
                'product',
                (string) $product->id,
                [(string) $product->id],
                $actor,
                hint: $this->hint($product),
                changedFields: array_keys($attrs),
                auditMeta: ['sku' => $product->sku, 'status' => $status->value],
                version: (int) $product->version,
                adminOnly: ! $product->isPublished(),
            );

            return $product->refresh();
        });

        $this->invalidate($result);

        return $result;
    }

    private function resolvePrice(array $input, ?Product $product): ?int
    {
        if (array_key_exists('price', $input)) {
            return $this->toMinor($input['price']);
        }

        return $product?->base_price_minor;
    }

    /**
     * @param  list<string>  $codes
     * @return array<string, AttributeDefinition> code => definition
     */
    private function definitionsForCodes(array $codes): array
    {
        if ($codes === []) {
            return [];
        }

        return AttributeDefinition::query()
            ->whereIn('code', $codes)
            ->with('translations')
            ->get()
            ->keyBy('code')
            ->all();
    }

    /**
     * @return list<string> the attribute codes marked required for the category
     */
    private function requiredCodes(?int $categoryId): array
    {
        if ($categoryId === null) {
            return [];
        }

        $definitionIds = CategoryAttribute::query()
            ->where('category_id', $categoryId)
            ->where('is_required', true)
            ->pluck('attribute_definition_id')
            ->all();

        if ($definitionIds === []) {
            return [];
        }

        return AttributeDefinition::query()->whereIn('id', $definitionIds)->pluck('code')->all();
    }

    /**
     * Publish-completeness gate (§07). A draft may be incomplete; publishing is
     * refused unless name, price, category and every required category attribute
     * are present. Nothing is fabricated to satisfy the check — the required
     * value may come from the incoming edit or an already-persisted attribute row.
     *
     * @param  list<string>  $requiredCodes
     */
    private function assertPublishable(Product $product, array $requiredCodes): void
    {
        if ($product->translationValue('name') === null || $product->translationValue('name') === '') {
            throw new ApiException(422, 'INCOMPLETE_PRODUCT', __('catalog.errors.INCOMPLETE_PRODUCT'));
        }
        if ($product->category_id === null || $product->base_price_minor === null) {
            throw new ApiException(422, 'INCOMPLETE_PRODUCT', __('catalog.errors.INCOMPLETE_PRODUCT'));
        }

        foreach ($requiredCodes as $code) {
            // Check resolved typed values, not the unvalidated incoming representation.
            $filled = $product->attributeValues()
                ->whereNull('variant_id')
                ->whereHas('attribute', fn ($q) => $q->where('code', $code))
                ->get()
                ->contains(fn ($av) => AttributeValueResolver::isFilled(
                    $av->value_text ?? $av->value_number ?? $av->value_bool ?? $av->value_option_id ?? $av->value_multi,
                ));
            if (! $filled) {
                throw new ApiException(422, 'MISSING_REQUIRED_ATTRIBUTE', __('catalog.errors.MISSING_REQUIRED_ATTRIBUTE', ['code' => $code]), ['attributeCode' => $code]);
            }
        }
    }

    /**
     * Public-safe realtime hint. Deliberately excludes cost, margin and any
     * supplier metadata (§07 / §25).
     *
     * @return array<string, mixed>
     */
    private function hint(Product $product): array
    {
        return [
            'slug' => $product->slug,
            'sku' => $product->sku,
            'status' => $product->status->value,
            'price' => $product->base_price_minor !== null ? (int) round($product->base_price_minor / 100) : null,
            'categoryId' => $product->category_id !== null ? (string) $product->category_id : null,
        ];
    }

    public function invalidate(Product $product): void
    {
        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetEntity('product', (string) $product->id);
    }

    private function uniqueSlug(string $base, ?int $ignoreId): string
    {
        $slug = $base;
        $i = 1;
        while (Product::query()->where('slug', $slug)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $slug = $base.'-'.++$i;
        }

        return $slug;
    }

    /**
     * An operator-typed slug is never silently renamed (BUG-001): a clash with a live
     * or archived row is a 409 that names the owner. A derived slug keeps the
     * historical suffix behaviour, re-checked against archived rows so the UNIQUE
     * index can never be hit.
     *
     * @param  list<string|null>  $seeds
     */
    private function resolveSlug(?string $explicit, array $seeds, ?int $ignoreId): string
    {
        $slug = $explicit ?? $this->uniqueSlug(Slug::make(null, $seeds, 'p'), $ignoreId);

        $this->assertIdentifierFree(Product::class, 'slug', $slug, 'slug', 'SLUG_TAKEN', $ignoreId, [
            'sku' => 'sku',
        ]);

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
