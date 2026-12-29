<?php

namespace App\Services\Catalog;

use App\Domain\Money;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionStatus;
use App\Models\Product;
use App\Models\ProductAttributeValue;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\User;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\UnitPrice;
use Illuminate\Support\Collection;

/**
 * Resolves REAL price-label data for a batch of sellables (§6, §10).
 *
 * The single most important guarantee of this feature is that a printed sticker
 * carries the price the storefront would actually charge for ONE unit of the
 * chosen sellable today — never a wholesale/VIP/coupon/cart price, never a value
 * the client cached, and never a second pricing implementation. So this service
 * does no arithmetic of its own: it drives the authoritative PricingEngine once
 * for the whole batch (bounded, NOT one request per product) on a *generic-buyer*
 * context (no personalisation) with visibility bypassed so unpublished drafts can
 * still be labelled, and formats exactly what the engine returned. Variant lines
 * resolve their own price (the engine already folds the variant delta in ONCE —
 * see PriceListResolver — so the delta is never applied twice here).
 *
 * Cost, margin and supplier data are confidential and never touched (§6): only
 * public retail-facing fields are projected. Store identity (logo/name/phone/
 * address) is intentionally absent — it is bound on the client from the single
 * Store Settings source of truth, so this stays the one authority for *product*
 * and *price* data and nothing else.
 */
final class PriceLabelDataService
{
    /** Benefits that express a per-unit reduction worth a "sale" story on a sticker. */
    private const LINE_BENEFITS = [
        PromotionBenefitType::Percent,
        PromotionBenefitType::Fixed,
        PromotionBenefitType::SalePrice,
    ];

    public function __construct(private readonly PricingEngine $pricing) {}

    /**
     * Resolve a bounded batch of label data blocks for the requested sellables.
     *
     * @param  list<array{type: string, id: int}>  $targets  ('product' | 'variant')
     * @return array<string, array<string, mixed>> keyed "type:id"; an unresolvable
     *         sellable yields ['resolved' => false] rather than a fabricated row.
     */
    public function resolve(array $targets, User $actor): array
    {
        $targets = array_values(array_filter(
            $targets,
            static fn ($t): bool => is_array($t)
                && in_array($t['type'] ?? null, ['product', 'variant'], true)
                && isset($t['id']) && (int) $t['id'] > 0,
        ));

        if ($targets === []) {
            return [];
        }

        $productIds = [];
        $variantIds = [];
        foreach ($targets as $t) {
            if ($t['type'] === 'variant') {
                $variantIds[] = (int) $t['id'];
            } else {
                $productIds[] = (int) $t['id'];
            }
        }

        $variants = $variantIds === []
            ? collect()
            : ProductVariant::query()
                ->with(['images', 'product' => fn ($q) => $this->productRelations($q)])
                ->whereIn('id', array_unique($variantIds))
                ->get()
                ->keyBy('id');

        $ownerIds = $variants->pluck('product_id')->map(fn ($v) => (int) $v)->all();

        // Load parents for every requested product and every variant owner in one query.
        $allProductIds = array_values(array_unique([...$productIds, ...$ownerIds]));
        $products = $allProductIds === []
            ? collect()
            : $this->loadProducts($allProductIds);

        // One engine pass for the entire batch (§10: never one request per product).
        $lines = array_map(
            static fn (array $t): array => ['type' => $t['type'], 'id' => (int) $t['id'], 'qty' => '1'],
            $targets,
        );
        $ctx = PricingContext::forUser(null, null, null, true);
        $prices = $this->pricing->priceCatalog($lines, $ctx);

        $campaigns = $this->loadCampaigns($prices);

        $out = [];
        foreach ($targets as $t) {
            $key = $t['type'].':'.(int) $t['id'];
            $unit = $prices[$key] ?? null;

            if ($t['type'] === 'variant') {
                $variant = $variants->get((int) $t['id']);
                $product = $variant?->product;
            } else {
                $product = $products->get((int) $t['id']);
                $variant = null;
            }

            if ($product === null) {
                $out[$key] = ['sellableType' => $t['type'], 'sellableId' => (string) (int) $t['id'], 'resolved' => false];

                continue;
            }

            $campaign = $unit?->promotionId !== null ? $campaigns->get((int) $unit->promotionId) : null;
            $out[$key] = $this->block($product, $variant, $unit, $campaign);
        }

        return $out;
    }

    /**
     * @param  array<string, UnitPrice|null>  $prices
     * @return Collection<int, Promotion>
     */
    private function loadCampaigns(array $prices): Collection
    {
        $ids = [];
        foreach ($prices as $unit) {
            if ($unit?->promotionId !== null) {
                $ids[] = (int) $unit->promotionId;
            }
        }

        if ($ids === []) {
            return collect();
        }

        return Promotion::query()
            ->with(['translations', 'benefits'])
            ->whereIn('id', array_unique($ids))
            ->get()
            ->keyBy('id');
    }

    /** @param  \Illuminate\Database\Eloquent\Builder<Product>  $q */
    private function productRelations($q): void
    {
        $q->with([
            'translations',
            'brand',
            'category.translations',
            'images',
            'variants.images',
            'attributeValues.attribute.translations',
            'attributeValues.option.translations',
        ]);
    }

    /** @param  list<int>  $ids  @return Collection<int, Product> */
    private function loadProducts(array $ids): Collection
    {
        return Product::query()
            ->with([
                'translations',
                'brand',
                'category.translations',
                'images',
                'variants.images',
                'attributeValues.attribute.translations',
                'attributeValues.option.translations',
            ])
            ->whereIn('id', $ids)
            ->get()
            ->keyBy('id');
    }

    /**
     * @return array<string, mixed>
     */
    private function block(Product $product, ?ProductVariant $variant, ?UnitPrice $unit, ?Promotion $campaign): array
    {
        $slug = (string) $product->slug;
        $origin = rtrim((string) config('lumex.frontend_url', 'https://lumex.am'), '/');
        $canonical = $origin.'/product/'.$slug;

        $payload = [
            'sellableType' => $variant !== null ? 'variant' : 'product',
            'sellableId' => (string) ($variant?->id ?? $product->id),
            'productId' => (string) $product->id,
            'slug' => $slug,
            'url' => $variant !== null ? $canonical.'?variant='.(int) $variant->id : $canonical,
            'resolved' => true,
            'product' => [
                'name' => $product->localized('name'),
                // Admin-only identity, exposed alongside (never instead of) the
                // manufacturer SKU below. Derived from Product::internalCode().
                'internalCode' => $product->internalCode(),
                'sku' => $variant?->sku ?: $product->sku,
                'brandName' => $product->brand?->name,
                'categoryName' => $product->relationLoaded('category') && $product->category !== null
                    ? $product->category->localized('name') : null,
                'manufacturerModel' => $product->manufacturer_model,
                'barcode' => $product->barcode,
                'gtin' => $product->gtin,
                'unit' => $product->unit,
                'imageUrl' => $this->primaryImageUrl($product->images),
                'imageUrls' => $this->imageUrls($product->images),
                'specs' => $this->specs($product, $variant?->id),
            ],
            'variant' => $variant === null ? null : [
                'id' => (string) $variant->id,
                'sku' => $variant->sku,
                'label' => $this->variantLabel($variant),
                'combination' => (array) ($variant->combination ?? []),
                'colorHex' => $variant->color_hex,
                'finish' => $variant->finish,
                'size' => $variant->size,
                'imageUrl' => $this->primaryImageUrl($variant->images) ?? $this->primaryImageUrl($product->images),
            ],
            'pricing' => $this->pricingBlock($unit, $campaign),
        ];

        return $payload;
    }

    /**
     * @return array<string, mixed>
     */
    private function pricingBlock(?UnitPrice $unit, ?Promotion $campaign): array
    {
        if ($unit === null) {
            // Unpriced (e.g. no base price): signal explicitly so the client refuses
            // to print a sticker with an unresolved price rather than a zero (§6).
            return ['resolved' => false, 'currency' => null, 'currentMinor' => null, 'current' => null,
                'originalMinor' => null, 'original' => null, 'discountMinor' => null, 'discount' => null,
                'discountPercent' => 0, 'hasDiscount' => false, 'promo' => null];
        }

        $discountMinor = $unit->discountMinor();

        return [
            'resolved' => true,
            'currency' => $unit->currency,
            'currentMinor' => $unit->finalMinor,
            'current' => $this->major($unit->finalMinor),
            'originalMinor' => $unit->baseMinor,
            'original' => $this->major($unit->baseMinor),
            'discountMinor' => $discountMinor,
            'discount' => $this->major($discountMinor),
            'discountPercent' => $unit->discountPercent(),
            'hasDiscount' => $discountMinor > 0,
            'promo' => $this->promoBlock($campaign, $unit),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function promoBlock(?Promotion $campaign, UnitPrice $unit): ?array
    {
        if ($campaign === null) {
            return null;
        }

        $benefit = $campaign->benefits->first(
            fn (PromotionBenefit $b): bool => in_array($b->type, self::LINE_BENEFITS, true),
        );

        if ($benefit === null) {
            return null;
        }

        $active = $campaign->effectiveStatus() === PromotionStatus::Active;

        return [
            'id' => (string) $campaign->id,
            'name' => [
                'hy' => $campaign->translationValue('title', 'hy') ?? $campaign->reference,
                'ru' => $campaign->translationValue('title', 'ru') ?? $campaign->reference,
            ],
            'active' => $active,
            'startsAt' => $campaign->starts_at?->toIso8601String(),
            'endsAt' => $campaign->ends_at?->toIso8601String(),
        ];
    }

    /**
     * Localized variant label from its combination values (mirrors
     * ProductVariantResource). Falls back to the SKU so a label is never blank.
     *
     * @return array<string, string>
     */
    private function variantLabel(ProductVariant $variant): array
    {
        $combination = (array) ($variant->combination ?? []);
        $text = implode(' / ', array_values(array_filter(array_map(
            static fn ($v) => is_scalar($v) ? (string) $v : null,
            $combination,
        ))));

        $label = $text !== '' ? $text : (string) $variant->sku;

        return ['hy' => $label, 'ru' => $label];
    }

    /**
     * Flat localized spec list. Product-level rows carry a null variant_id; a
     * variant's own values (variant_id = the variant) override/extend them so the
     * sticker for a specific variant reflects that variant's attributes (§7).
     *
     * @return list<array{key: array<string,string>, value: array<string,string>}>
     */
    private function specs(Product $product, ?int $variantId): array
    {
        if (! $product->relationLoaded('attributeValues')) {
            return [];
        }

        $out = [];
        foreach ($product->attributeValues as $av) {
            if ((int) $av->variant_id !== (int) $variantId) {
                continue;
            }
            if (! $av->relationLoaded('attribute')) {
                continue;
            }
            $out[] = [
                'key' => $av->attribute->localized('label'),
                'value' => ['hy' => $this->renderValue($av, 'hy'), 'ru' => $this->renderValue($av, 'ru')],
            ];
        }

        return $out;
    }

    private function renderValue(ProductAttributeValue $av, string $locale): string
    {
        return match ($av->value_type) {
            \App\Enums\AttributeType::Boolean => $av->value_bool ? '✓' : '—',
            \App\Enums\AttributeType::Select => $this->optionLabel($av, $locale),
            \App\Enums\AttributeType::MultiSelect => implode(', ', array_map(
                fn ($id) => $this->multiOptionLabel($av, (int) $id, $locale),
                (array) ($av->value_multi ?? []),
            )),
            \App\Enums\AttributeType::Measurement => trim(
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

        return (string) ($av->option->localized('label')[$locale] ?? '');
    }

    /**
     * Multi-select option ids resolve from the eager-loaded attribute options when
     * present; otherwise the raw id is used so nothing is queried at render time.
     */
    private function multiOptionLabel(ProductAttributeValue $av, int $optionId, string $locale): string
    {
        if ($av->attribute->relationLoaded('options')) {
            $option = $av->attribute->options->firstWhere('id', $optionId);
            if ($option !== null) {
                return (string) ($option->localized('label')[$locale] ?? $optionId);
            }
        }

        return (string) $optionId;
    }

    /** @param  Collection<int, ProductImage>|iterable<ProductImage>  $images */
    private function primaryImageUrl($images): ?string
    {
        foreach ($images as $image) {
            $url = $this->imageUrl($image);
            if ($url !== null) {
                return $url;
            }
        }

        return null;
    }

    /** @param  iterable<ProductImage>  $images  @return list<string> */
    private function imageUrls($images): array
    {
        $out = [];
        foreach ($images as $image) {
            $url = $this->imageUrl($image);
            if ($url !== null) {
                $out[] = $url;
            }
        }

        return $out;
    }

    private function imageUrl(ProductImage $image): ?string
    {
        return $image->disk === 'public' ? (string) url('/storage/'.$image->path) : null;
    }

    private function major(?int $minorUnits): ?float
    {
        return $minorUnits === null ? null : (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
