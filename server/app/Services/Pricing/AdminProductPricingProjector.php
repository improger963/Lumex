<?php

namespace App\Services\Pricing;

use App\Domain\Money;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionStatus;
use App\Models\Product;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * The single admin read-model projection over the authoritative pricing engine.
 *
 * Both the product directory (AdminProductController) and the Discounts worklist
 * (AdminProductDiscountController) render the *same* engine-resolved numbers
 * through this class: the effective unit price, the original price, the discount
 * percentage/amount, the winning campaign's name, the PricingSummary explanation
 * block and — crucially — profit/margin measured on the EFFECTIVE selling price,
 * never the raw base. The engine is the only thing that decides a price; this
 * class only formats what it already computed (Backend V5 §03/§26/§36).
 *
 * The campaign surfaced for a product is the one the engine actually applied
 * (UnitPrice::promotionId), so a product carried by a broader category/brand
 * campaign — not just a directly-named product discount — shows the same
 * promotion the storefront charges, instead of silently reading "No discount".
 */
final class AdminProductPricingProjector
{
    /** Benefit types that express a per-unit reduction the admin can display. */
    private const LINE_BENEFITS = [
        PromotionBenefitType::Percent,
        PromotionBenefitType::Fixed,
        PromotionBenefitType::SalePrice,
    ];

    public function __construct(private readonly PricingEngine $pricing) {}

    /**
     * Resolve a batch of products through the engine once and project each one.
     *
     * @param  iterable<Product>  $products
     * @return array<string, array<string, mixed>> keyed by (string) product id
     */
    public function forProducts(iterable $products, User $actor): array
    {
        $products = $products instanceof Collection ? $products->all() : (is_array($products) ? $products : iterator_to_array($products));

        if ($products === []) {
            return [];
        }

        // Admin preview context: the operator sees the price a *generic* buyer
        // would get, with visibility rules bypassed so drafts still resolve (§26).
        $ctx = PricingContext::forUser($actor, null, null, true);

        $lines = array_map(
            static fn (Product $p): array => ['type' => 'product', 'id' => (int) $p->id],
            $products,
        );

        $prices = $this->pricing->priceCatalog($lines, $ctx);

        // Resolve each winning campaign by the id the engine chose, not by a
        // product-target relationship — category/brand/global winners have no
        // per-product target row, so a relationship lookup would miss them.
        $campaignIds = [];
        foreach ($prices as $unit) {
            if ($unit?->promotionId !== null) {
                $campaignIds[] = (int) $unit->promotionId;
            }
        }

        $campaigns = $campaignIds === []
            ? collect()
            : Promotion::query()
                ->with(['translations', 'benefits'])
                ->whereIn('id', array_unique($campaignIds))
                ->get()
                ->keyBy('id');

        $canSeeCost = $actor->canPermission('products.costPrice');
        $out = [];

        foreach ($products as $product) {
            $unit = $prices['product:'.$product->id] ?? null;
            $campaign = $unit?->promotionId !== null ? $campaigns->get((int) $unit->promotionId) : null;
            $out[(string) $product->id] = $this->block($product, $unit, $campaign, $canSeeCost);
        }

        return $out;
    }

    /**
     * The full admin pricing projection for one product.
     *
     * @return array<string, mixed>
     */
    public function forProduct(Product $product, User $actor): array
    {
        return $this->forProducts([$product], $actor)[(string) $product->id] ?? [];
    }

    /**
     * Merge engine pricing onto a ProductResource payload.
     *
     * @return array<string, mixed>
     */
    private function block(Product $product, ?UnitPrice $unit, ?Promotion $campaign, bool $canSeeCost): array
    {
        if ($unit === null) {
            return [];
        }

        $payload = $this->priceBlock($unit);

        $discount = $this->discountBlock($campaign, $unit);

        if ($discount !== []) {
            $payload = array_merge($payload, $discount);
        }

        // Profit and margin are measured on the price the customer actually pays,
        // overriding ProductResource's base-price figures when a campaign applies.
        if ($canSeeCost && $product->cost_price_minor !== null && $unit->finalMinor > 0) {
            $margin = $unit->finalMinor - (int) $product->cost_price_minor;
            $payload['marginMinor'] = $margin;
            $payload['marginPercent'] = round(($margin / $unit->finalMinor) * 100, 2);
        }

        return $payload;
    }

    /**
     * Authoritative money for the row, straight from the engine. `originalPrice` is
     * the resolved base, `price` the lattice-rounded final unit price — both in AMD
     * major, matching ProductResource. `pricing` carries the full explanation chain
     * so the page never re-derives anything.
     *
     * @return array<string, mixed>
     */
    private function priceBlock(UnitPrice $unit): array
    {
        $summary = [
            'basePrice' => $this->major($unit->baseMinor),
            'effectivePrice' => $this->major($unit->finalMinor),
            'discountAmount' => $this->major($unit->discountMinor()),
            'discountPercent' => $unit->discountPercent(),
            'source' => $unit->source,
            'status' => $unit->status,
            'currency' => $unit->currency,
            'priceListCode' => $unit->priceListCode,
            'promotionId' => $unit->promotionId === null ? null : (string) $unit->promotionId,
            'startsAt' => $unit->startsAt?->toIso8601String(),
            'endsAt' => $unit->endsAt?->toIso8601String(),
            'tier' => $unit->tier,
            'applied' => $unit->applied,
            'rejected' => $unit->rejected,
        ];

        // The percentage the operator sees is the reduction the engine actually
        // applied, so a product carried by a broader campaign that out-prioritises
        // its own discount never reports a stale number.
        return [
            'price' => $summary['effectivePrice'],
            'originalPrice' => $summary['basePrice'],
            'pricing' => $summary,
            'discountPercent' => $summary['discountPercent'],
            'activePromoSource' => $unit->source === 'none' ? null : $unit->source,
        ];
    }

    /**
     * The campaign the admin surfaces for this product, in the legacy ProductDiscount
     * shape. Free-shipping / subtotal-only campaigns are real but grant no per-unit
     * reduction, so they are not a discount row and return an empty block.
     *
     * @return array<string, mixed>
     */
    private function discountBlock(?Promotion $campaign, UnitPrice $unit): array
    {
        if ($campaign === null) {
            return [];
        }

        $benefit = $this->lineBenefit($campaign);

        if ($benefit === null) {
            return [];
        }

        $status = $this->discountStatus($campaign->effectiveStatus());

        // `sale_price` replaces the unit price outright, so the equivalent per-unit
        // reduction is derived from the engine's own resolved base — never guessed.
        $saleDelta = $benefit->type === PromotionBenefitType::SalePrice
            ? max(0, $unit->baseMinor - (int) $benefit->sale_price_minor)
            : null;

        $type = $benefit->type === PromotionBenefitType::Percent ? 'percent' : 'fixed';
        $value = match (true) {
            $benefit->type === PromotionBenefitType::Percent => (float) $benefit->percent,
            $benefit->type === PromotionBenefitType::Fixed => $this->major((int) $benefit->amount_minor),
            default => $this->major((int) $saleDelta),
        };

        $discount = [
            'type' => $type,
            'value' => $value,
            'active' => $status === 'active',
            'name' => [
                'hy' => $campaign->translationValue('title', 'hy') ?? $campaign->reference,
                'ru' => $campaign->translationValue('title', 'ru') ?? $campaign->reference,
            ],
            'campaignId' => (string) $campaign->id,
            'draft' => $campaign->status === PromotionStatus::Draft,
            'archived' => $campaign->status === PromotionStatus::Archived,
        ];

        if ($campaign->starts_at !== null) {
            $discount['startsAt'] = $campaign->starts_at->toIso8601String();
        }
        if ($campaign->ends_at !== null) {
            $discount['endsAt'] = $campaign->ends_at->toIso8601String();
        }

        return [
            'discount' => $discount,
            'discountStatus' => $status,
        ];
    }

    private function lineBenefit(Promotion $campaign): ?PromotionBenefit
    {
        return $campaign->benefits->first(
            fn (PromotionBenefit $b): bool => in_array($b->type, self::LINE_BENEFITS, true) && $this->benefitHasValue($b),
        );
    }

    /** A benefit row whose own value column is missing cannot be displayed as a discount. */
    private function benefitHasValue(PromotionBenefit $benefit): bool
    {
        return match ($benefit->type) {
            PromotionBenefitType::Percent => (int) $benefit->percent > 0,
            PromotionBenefitType::Fixed => (int) $benefit->amount_minor > 0,
            PromotionBenefitType::SalePrice => $benefit->sale_price_minor !== null,
            default => false,
        };
    }

    private function discountStatus(PromotionStatus $effective): string
    {
        return match ($effective) {
            PromotionStatus::Active => 'active',
            PromotionStatus::Scheduled => 'scheduled',
            PromotionStatus::Expired => 'expired',
            default => 'inactive',
        };
    }

    private function major(?int $minorUnits): ?float
    {
        if ($minorUnits === null) {
            return null;
        }

        return (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
