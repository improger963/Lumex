<?php

namespace App\Http\Resources;

use App\Enums\AttributeType;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Product;
use App\Models\ProductAttributeValue;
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
 * `specs` is derived from typed attribute values so the existing storefront
 * ProductSpec renderer keeps working while the database stays structured (§09).
 *
 * @mixin Product
 */
class ProductResource extends JsonResource
{
    use FormatsMoney;

    public function __construct(Product $product, protected readonly bool $admin = false)
    {
        parent::__construct($product);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Product $p */
        $p = $this->resource;

        // Rating chips are attached by Product::withReviewStats(). A query that did not
        // ask for them must yield null, not 0: the client hides the chip on null and
        // would otherwise advertise a one-star-less "0.0 (0)" everywhere (§6).
        // getAttributes() is used because Model::shouldBeStrict() refuses reads of
        // columns a query never selected.
        $stats = $p->getAttributes();
        $reviewCount = isset($stats['review_count']) ? (int) $stats['review_count'] : null;
        $ratingAvg = isset($stats['rating_avg']) ? round((float) $stats['rating_avg'], 1) : null;

        $payload = [
            'id' => (string) $p->id,
            'slug' => $p->slug,
            'sku' => $p->sku,
            'manufacturerModel' => $p->manufacturer_model,
            'barcode' => $p->barcode,
            'gtin' => $p->gtin,
            'name' => $p->localized('name'),
            'description' => $p->localized('description'),
            'price' => $this->major($p->base_price_minor),
            'priceMinor' => $p->base_price_minor,
            'currency' => $p->currency,
            'unit' => $p->unit,
            'package' => $p->package,
            'dimensions' => $p->dimensions,
            'categoryId' => $p->category_id !== null ? (string) $p->category_id : null,
            'brandId' => $p->brand_id !== null ? (string) $p->brand_id : null,
            'category' => $p->relationLoaded('category') && $p->category !== null
                ? ['id' => (string) $p->category->id, 'slug' => $p->category->slug, 'name' => $p->category->localized('name')]
                : null,
            'brand' => $p->relationLoaded('brand') && $p->brand !== null
                ? ['id' => (string) $p->brand->id, 'slug' => $p->brand->slug, 'name' => $p->brand->name]
                : null,
            'images' => $p->relationLoaded('images')
                ? ProductImageResource::collection($p->images)->resolve($request)
                : [],
            'specs' => $this->specs($request),
            'variants' => $p->relationLoaded('variants')
                ? ProductVariantResource::collection($p->variants)->resolve($request)
                : [],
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
            // The directory's stable record code — the database's own auto-increment,
            // which is what the operator reads, sorts on and copies to a ticket.
            $payload['internalCode'] = (int) $p->id;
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
        $product = $this->resource;
        if (! $product->relationLoaded('attributeValues')) {
            return [];
        }

        $out = [];
        foreach ($product->attributeValues as $av) {
            if (! $av->relationLoaded('attribute')) {
                continue;
            }
            $attr = $av->attribute;
            $out[] = [
                'key' => $attr->localized('label'),
                'value' => ['hy' => $this->renderValue($av, 'hy'), 'ru' => $this->renderValue($av, 'ru')],
            ];
        }

        return $out;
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
