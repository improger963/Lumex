<?php

namespace App\Http\Resources;

use App\Enums\AttributeType;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Product;
use App\Models\ProductAttributeValue;
use App\Models\ProductVariant;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * PUBLIC product projection (V3 §14).
 *
 * Never serializes the raw Eloquent model. cost_price_minor, created_by and
 * any supplier/commercial metadata are strictly excluded — public responses
 * answer §07's "never expose confidential cost prices" rule. Stock is absent by
 * design (inventory is V4); nothing is fabricated (§14).
 *
 * `specs` is derived from typed attribute values, with legacy variant
 * combination axes as a read-only fallback, so the existing storefront
 * ProductSpec renderer keeps working while the database stays structured (§09).
 *
 * @mixin Product
 */
class ProductResource extends JsonResource
{
    use FormatsMoney;

    public function __construct(
        Product $product,
        protected readonly bool $admin = false,
        protected readonly ?ProductVariant $variant = null,
    ) {
        parent::__construct($product);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Product $p */
        $p = $this->resource;
        $variant = $this->variant;

        // Variant resources reuse the parent's eager-loaded values instead of
        // triggering per-card relation queries.
        if ($p->relationLoaded('variants')) {
            foreach ($p->variants as $item) {
                $item->setRelation('product', $p);
            }
        }

        // Rating chips are attached by Product::withReviewStats(). A query that did not
        // ask for them must yield null, not 0: the client hides the chip on null and
        // would otherwise advertise a one-star-less "0.0 (0)" everywhere (§6).
        // getAttributes() is used because Model::shouldBeStrict() refuses reads of
        // columns a query never selected.
        $raw = $p->getAttributes();
        $reviewCount = isset($raw['review_count']) ? (int) $raw['review_count'] : null;
        $ratingAvg = isset($raw['rating_avg']) ? round((float) $raw['rating_avg'], 1) : null;

        $payload = [
            'id' => (string) $p->id,
            'catalogKey' => $variant === null ? 'product:'.$p->id : 'variant:'.$variant->id,
            'parentProductId' => (string) $p->id,
            'variantId' => $variant !== null ? (string) $variant->id : null,
            'sellableType' => $variant === null ? 'product' : 'variant',
            'sellableId' => (string) ($variant?->id ?? $p->id),
            'slug' => $p->slug,
            'sku' => $variant?->sku ?? $p->sku,
            'manufacturerModel' => $p->manufacturer_model,
            'barcode' => $p->barcode,
            'gtin' => $p->gtin,
            'name' => $this->displayName($variant),
            'description' => $p->localized('description'),
            'price' => $this->major($p->base_price_minor + (int) ($variant?->price_delta_minor ?? 0)),
            'priceMinor' => $p->base_price_minor + (int) ($variant?->price_delta_minor ?? 0),
            'currency' => $p->currency,
            'unit' => $p->unit,
            'package' => $p->package,
            'dimensions' => $p->dimensions,
            // Commercial promise (separate from physical inventory availability).
            //
            // Read from the raw attribute map for the same reason as the review
            // stats above (BUG-016): Model::shouldBeStrict() raises
            // MissingAttributeException on a column the query never projected, so a
            // bare $p->availability_type turned every product response — admin
            // directory across all pagination/sort/filter variants, the editor,
            // storefront list/detail/related/by-ids/search and the discount picker —
            // into HTTP 500 as soon as code and schema disagreed. These BUG-015
            // columns are nullable deliberately: a product that never carried a
            // promise answers null, which the UI renders as "unspecified" rather
            // than as an invented default. This guards a projection, not a fault —
            // writes still hit the real columns via UpsertProduct, and
            // CatalogContractTest asserts the schema is present.
            //
            // Raw values bypass the model's casts, so each one is cast explicitly.
            'availabilityType' => $raw['availability_type'] ?? null,
            'leadTimeDays' => isset($raw['lead_time_days_min'], $raw['lead_time_days_max'])
                ? ['min' => (int) $raw['lead_time_days_min'], 'max' => (int) $raw['lead_time_days_max']]
                : null,
            'handlingDays' => isset($raw['handling_days']) ? (int) $raw['handling_days'] : null,
            'pickupReady' => isset($raw['pickup_ready']) ? (bool) $raw['pickup_ready'] : null,
            'categoryId' => $p->category_id !== null ? (string) $p->category_id : null,
            'brandId' => $p->brand_id !== null ? (string) $p->brand_id : null,
            'category' => $p->relationLoaded('category') && $p->category !== null
                ? ['id' => (string) $p->category->id, 'slug' => $p->category->slug, 'name' => $p->category->localized('name')]
                : null,
            'brand' => $p->relationLoaded('brand') && $p->brand !== null
                ? ['id' => (string) $p->brand->id, 'slug' => $p->brand->slug, 'name' => $p->brand->name]
                : null,
            'images' => $p->relationLoaded('images')
                ? ProductImageResource::collection($this->imagesFor($variant))->resolve($request)
                : [],
            'specs' => $this->specs($request),
            'attributes' => $this->resolvedAttributes($variant),
            'variants' => $variant === null && $p->relationLoaded('variants')
                ? $p->variants->map(fn (ProductVariant $item): array => ProductVariantResource::make($item)->resolve($request)
                    + [
                        'label' => $this->variantLabel($item),
                        'images' => ProductImageResource::collection($this->imagesFor($item))->resolve($request),
                        'specs' => $this->resolvedSpecs($item),
                        'attributes' => $this->resolvedAttributes($item),
                    ])
                    ->all()
                : [],
            // The main product is itself the default selectable variant option
            // (V3 §11). Storefronts render [defaultVariant, ...variants]; without
            // this projection the base configuration has no identity and can never
            // be re-selected once an alternate exists (§14, BUG-022).
            'defaultVariant' => $variant === null ? $this->defaultVariant($request) : null,
            'active' => $p->isPublished(),
            'featured' => $p->is_featured,
            'seo' => [
                'title' => $p->localized('seo_title'),
                'description' => $p->localized('seo_description'),
                'keywords' => $p->localized('seo_keywords'),
            ],
            'version' => $p->version,
            'reviewCount' => $reviewCount,
            'ratingAvg' => $ratingAvg,
            'createdAt' => $p->created_at?->toIso8601String(),
            'updatedAt' => $p->updated_at?->toIso8601String(),
        ];

        // Admin-only fields — gated by the caller's permission in the controller,
        // never by the client asking (§15).
        if ($this->admin) {
            $payload['status'] = $p->status->value;
            // The directory's stable record code — derived from the immutable
            // primary key via Product::internalCode(), the one authoritative
            // implementation (§1, LX-<id + 9999>). Never the raw id, never a
            // `#` prefix: the client renders this string verbatim.
            $payload['internalCode'] = $p->internalCode();
            $payload['costPriceMinor'] = $p->cost_price_minor;
            $payload['costPrice'] = $this->major($p->cost_price_minor);
            $payload['publishedAt'] = $p->published_at?->toIso8601String();
            $payload['archivedAt'] = $p->archived_at?->toIso8601String();
            $payload['sourceRefs'] = $p->source_refs;
            if ($p->cost_price_minor !== null && $p->base_price_minor > 0) {
                $margin = $p->base_price_minor - $p->cost_price_minor;
                $payload['marginMinor'] = $margin;
                $payload['marginPercent'] = round(($margin / $p->base_price_minor) * 100, 2);
            }
        }

        return $payload;
    }

    /**
     * Project typed attribute values into the frontend's flat ProductSpec shape.
     *
     * Requires `attributeValues.attribute.translations` and
     * `attributeValues.option.translations` to be eager loaded by the caller
     * (Model::shouldBeStrict forbids lazy loading outside production); when a
     * relation is absent the spec is simply skipped rather than queried.
     *
     * @return list<array{key: array<string,string>, value: array<string,string>}>
     */
    protected function specs(Request $request): array
    {
        return $this->resolvedSpecs($this->variant);
    }

    /**
     * Parent specifications with this variant's typed values overriding matching
     * attributes. Shared by catalog cards and the selected PDP variant.
     *
     * @return list<array{key: array<string,string>, value: array<string,string>}>
     */
    public function resolvedSpecs(?ProductVariant $variant = null): array
    {
        $product = $this->resource;
        $out = [];
        if ($product->relationLoaded('attributeValues')) {
            $values = $product->attributeValues
                ->filter(fn (ProductAttributeValue $av): bool => $av->variant_id === null)
                ->keyBy('attribute_definition_id');
            if ($variant !== null) {
                foreach ($product->attributeValues as $av) {
                    if ((int) $av->variant_id === (int) $variant->id) {
                        $values->put($av->attribute_definition_id, $av);
                    }
                }
            }

            foreach ($values as $av) {
                if (! $av->relationLoaded('attribute')) {
                    continue;
                }
                $attr = $av->attribute;
                $out[] = [
                    'key' => $attr->localized('label'),
                    'value' => ['hy' => $this->renderValue($av, 'hy'), 'ru' => $this->renderValue($av, 'ru')],
                ];
            }
        }

        // Legacy variants predate typed attribute values and may only carry
        // their distinguishing axes in `combination`. Project those real values
        // without inventing translations or duplicating a typed specification.
        if ($variant !== null) {
            $typedCodes = [];
            if ($product->relationLoaded('attributeValues')) {
                foreach ($product->attributeValues as $av) {
                    if (($av->variant_id === null || (int) $av->variant_id === (int) $variant->id)
                        && $av->relationLoaded('attribute')) {
                        $typedCodes[] = $av->attribute->code;
                    }
                }
            }
            foreach ((array) ($variant->combination ?? []) as $axis => $raw) {
                $code = (string) $axis;
                if (! is_scalar($raw) || in_array($code, $typedCodes, true)) {
                    continue;
                }
                $value = trim((string) $raw);
                if ($value === '') {
                    continue;
                }
                $out[] = [
                    'key' => self::combinationAxisLabel($code),
                    'value' => ['hy' => $value, 'ru' => $value],
                ];
            }
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function resolvedAttributes(?ProductVariant $variant = null): array
    {
        $out = [];
        if ($this->resource->relationLoaded('attributeValues')) {
            $values = $this->resource->attributeValues
                ->filter(fn (ProductAttributeValue $av): bool => $av->variant_id === null)
                ->keyBy('attribute_definition_id');
            if ($variant !== null) {
                foreach ($this->resource->attributeValues as $value) {
                    if ((int) $value->variant_id === (int) $variant->id) {
                        $values->put($value->attribute_definition_id, $value);
                    }
                }
            }
            foreach ($values as $value) {
                if (! $value->relationLoaded('attribute')) {
                    continue;
                }
                $out[$value->attribute->code] = match ($value->value_type) {
                    AttributeType::Boolean => $value->value_bool,
                    AttributeType::Select => $value->relationLoaded('option') ? $value->option?->value : null,
                    AttributeType::MultiSelect => $value->attribute->relationLoaded('options')
                        ? $value->attribute->options->whereIn('id', $value->value_multi ?? [])->pluck('value')->all() : [],
                    AttributeType::Integer => $value->value_number !== null ? (int) $value->value_number : null,
                    AttributeType::Decimal => $value->value_number !== null ? (float) $value->value_number : null,
                    AttributeType::Measurement => ['value' => $value->value_number !== null ? (float) $value->value_number : null, 'text' => $value->value_text, 'unit' => $value->value_unit],
                    default => $value->value_text ?? $value->value_number,
                };
            }
        }

        if ($variant !== null) {
            foreach ((array) ($variant->combination ?? []) as $axis => $raw) {
                $code = (string) $axis;
                if (! is_scalar($raw) || array_key_exists($code, $out)) {
                    continue;
                }
                $value = trim((string) $raw);
                if ($value !== '') {
                    $out[$code] = $value;
                }
            }
        }

        return $out;
    }

    /** @return array{hy: string, ru: string} */
    public static function combinationAxisLabel(string $axis): array
    {
        $key = 'catalog.variant_axes.'.strtolower($axis);
        $fallback = ucfirst(str_replace(['_', '-'], ' ', $axis));
        $hy = (string) trans($key, [], 'hy');
        $ru = (string) trans($key, [], 'ru');

        return [
            'hy' => $hy === $key ? $fallback : $hy,
            'ru' => $ru === $key ? ($hy === $key ? $fallback : $hy) : $ru,
        ];
    }

    /** @return array{hy: string, ru: string} */
    public function displayName(?ProductVariant $variant = null): array
    {
        $name = $this->resource->localized('name');
        if ($variant === null) {
            return $name;
        }

        $label = $this->variantLabel($variant);
        foreach ($name as $locale => $value) {
            $distinguishing = trim((string) ($label[$locale] ?? ''));
            if ($distinguishing !== '' && ! str_contains(mb_strtolower($value), mb_strtolower($distinguishing))) {
                $name[$locale] = trim($value.' — '.$distinguishing);
            }
        }

        return $name;
    }

    /** @return array{hy: string, ru: string} */
    private function variantLabel(ProductVariant $variant): array
    {
        $labels = ['hy' => [], 'ru' => []];
        if ($this->resource->relationLoaded('attributeValues')) {
            foreach ($this->resource->attributeValues as $av) {
                if ((int) $av->variant_id !== (int) $variant->id || ! $av->relationLoaded('attribute')) {
                    continue;
                }
                foreach (['hy', 'ru'] as $locale) {
                    $value = $this->renderValue($av, $locale);
                    if ($value !== '' && ! in_array($value, $labels[$locale], true)) {
                        $labels[$locale][] = $value;
                    }
                }
            }
        }

        foreach ($labels as $locale => $values) {
            if ($values === []) {
                $combination = array_values(array_filter((array) ($variant->combination ?? [])));
                $labels[$locale] = $combination === [] ? [] : [implode(' / ', $combination)];
            }
        }

        // Legacy variants may only carry the raw combination. Resolve each axis
        // through the parent's typed select value so Russian does not fall back to
        // an Armenian stored label (and no relation is lazy-loaded per card).
        foreach (array_filter((array) ($variant->combination ?? [])) as $axis => $raw) {
            if (! $this->resource->relationLoaded('attributeValues')) {
                break;
            }
            foreach ($this->resource->attributeValues as $av) {
                if ((int) $av->variant_id !== 0 || ! $av->relationLoaded('attribute') || ! $av->relationLoaded('option')) {
                    continue;
                }
                if ($av->option === null || $av->attribute->code !== $axis) {
                    continue;
                }
                $optionValues = array_map('mb_strtolower', [
                    (string) $av->option->value,
                    (string) $av->option->translationValue('label', 'hy'),
                    (string) $av->option->translationValue('label', 'ru'),
                ]);
                if (! in_array(mb_strtolower((string) $raw), $optionValues, true)) {
                    continue;
                }
                $localized = $av->option->localized('label');
                $labels['hy'] = array_map(
                    fn ($value) => $this->replaceCombinationValue($value, (string) $raw, (string) $localized['hy']),
                    $labels['hy'],
                );
                $labels['ru'] = array_map(
                    fn ($value) => $this->replaceCombinationValue($value, (string) $raw, (string) $localized['ru']),
                    $labels['ru'],
                );
                break;
            }
        }

        return ['hy' => implode(' / ', $labels['hy']), 'ru' => implode(' / ', $labels['ru'])];
    }

    private function replaceCombinationValue(string $label, string $raw, string $localized): string
    {
        return $localized !== '' ? str_replace($raw, $localized, $label) : $label;
    }

    /** @return \Illuminate\Support\Collection<int, \App\Models\ProductImage> */
    private function imagesFor(?ProductVariant $variant)
    {
        if ($variant === null) {
            return $this->resource->images->whereNull('variant_id');
        }
        $variantImages = $this->resource->images->where('variant_id', $variant->id);

        return $variantImages->isNotEmpty()
            ? $variantImages
            : $this->resource->images->whereNull('variant_id');
    }

    /**
     * The base product as a selectable variant option.
     *
     * Its identity is read from the product's own variant-axis attribute — the
     * colour/finish Select value (attribute code color/finish/…) whose option
     * label names the base configuration (e.g. "Chrome"). Its color_hex (the
     * designed swatch source, attribute_options.color_hex) paints the swatch when
     * present. A colour/finish value WITHOUT a swatch still labels the base, so
     * the option is never the full product name while a colour is tagged; a
     * swatch-bearing Select value is the fallback. Only when the operator has
     * tagged no colour at all is the option labelled by the product name, so the
     * base configuration is always present and default-selectable (BUG-022 §11).
     * No competing source of truth: this only projects identity; price and stock
     * stay engine-owned per the 'product' sellable.
     *
     * @return array<string, mixed>
     */
    private function defaultVariant(Request $request): array
    {
        $p = $this->resource;

        $label = null;
        $hex = null;
        if ($p->relationLoaded('attributeValues')) {
            $axis = null;   // the product's own colour/finish value — names the base
            $swatch = null; // a Select value whose option carries a colour hex
            foreach ($p->attributeValues as $av) {
                if ($av->variant_id !== null || $av->value_type !== AttributeType::Select) {
                    continue;
                }
                if (! $av->relationLoaded('option') || $av->option === null || ! $av->relationLoaded('attribute')) {
                    continue;
                }
                if ($av->option->color_hex !== null && $swatch === null) {
                    $swatch = $av;
                }
                if ($axis === null && $this->isColourAxis((string) $av->attribute->code)) {
                    $axis = $av;
                }
            }
            $chosen = $axis ?? $swatch;
            if ($chosen !== null) {
                $label = $chosen->option->localized('label');
                $hex = $chosen->option->color_hex !== null
                    ? '#'.ltrim((string) $chosen->option->color_hex, '#')
                    : null;
            }
        }

        return [
            'id' => 'base',
            'sku' => $p->sku,
            'label' => $label ?? $p->localized('name'),
            'colorHex' => $hex,
            'priceDelta' => 0,
        ];
    }

    /**
     * Whether a Select attribute code represents the product's colour/finish axis —
     * the variant identity the base option should carry (mirrors the variant
     * combination "color" key). Codes are operator-defined ASCII ([a-z0-9_]).
     */
    private function isColourAxis(string $code): bool
    {
        $code = strtolower($code);
        foreach (['color', 'colour', 'finish', 'shade', 'hue', 'paint'] as $needle) {
            if (str_contains($code, $needle)) {
                return true;
            }
        }

        return false;
    }

    private function renderValue(ProductAttributeValue $av, string $locale): string
    {
        return match ($av->value_type) {
            AttributeType::Boolean => $av->value_bool ? '✓' : '—',
            AttributeType::Select => $this->optionLabel($av, $locale),
            AttributeType::MultiSelect => implode(', ', array_map(
                fn ($id) => $this->multiOptionLabel($av, (int) $id, $locale),
                (array) ($av->value_multi ?? []),
            )),
            AttributeType::Measurement => trim(
                (string) ($av->value_number ?? $av->value_text).' '.(string) ($av->value_unit ?? ''),
            ),
            default => (string) ($av->value_text ?? $av->value_number ?? ''),
        };
    }

    private function optionLabel(ProductAttributeValue $av, string $locale): string
    {
        if (! $av->relationLoaded('option') || $av->option === null) {
            return (string) $av->value_text;
        }

        $labels = $av->option->localized('label');

        return (string) ($labels[$locale] ?? '');
    }

    /**
     * Multi-select option ids are resolved from an eager-loaded map when
     * present; otherwise we fall back to the raw value to avoid a query.
     */
    private function multiOptionLabel(ProductAttributeValue $av, int $optionId, string $locale): string
    {
        $labels = $this->multiLabels[$av->id][$locale] ?? null;

        return $labels !== null ? (string) ($labels[$optionId] ?? $optionId) : (string) $optionId;
    }

    /** @var array<int, array<string, array<int,string>>> populated by the controller when needed */
    protected array $multiLabels = [];
}
