<?php

namespace App\Services\Pricing;

use App\Domain\Money;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PricingRevision;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Promotion;
use App\Support\Qty;
use Illuminate\Support\Collection;

/**
 * THE authoritative pricing engine (Backend V5 §03).
 *
 * Every commercial number the platform emits — catalog price cards, PDP
 * prices, cart validation, admin previews, V6 checkout quotes — comes out of
 * this class. Controllers, resources and jobs must not compute prices; the
 * client must not either (§36): submitted prices, discounts and tiers are
 * always re-derived here.
 *
 * Composition order per sellable (the established LUMEX sequence):
 *   price list / stored base → winning line promotion → volume tier on top
 *   → lattice rounding (§05) → cart-scope promotions and coupons with §23
 *   allocation → configured tax breakdown (§21).
 * Guards mirror the client contract exactly: a "discount" that does not end
 * up strictly between 0 and the current price never applies, and a sellable
 * without a valid price is not purchasable — never zero-priced (§06).
 */
final class PricingEngine
{
    public function __construct(
        private readonly PriceListResolver $lists,
        private readonly PromotionEngine $promotions,
        private readonly CouponValidator $coupons,
        private readonly TaxResolver $tax,
    ) {}

    /**
     * Price cards for a set of sellables, keyed "type:id".
     *
     * @param  list<array{type: string, id: int, qty?: string}>  $lines
     * @return array<string, UnitPrice|null> null ⇒ no valid price (§06)
     */
    public function priceCatalog(array $lines, PricingContext $ctx): array
    {
        if ($lines === []) {
            return [];
        }

        $pairs = array_map(
            static fn (array $l): array => ['type' => $l['type'], 'id' => (int) $l['id']],
            $lines,
        );

        $bases = $this->lists->basePrices($pairs, $ctx);
        $metas = $this->loadMeta($pairs);
        $promos = $this->promotions->livePromotions($ctx->at);

        $out = [];

        foreach ($lines as $line) {
            $key = $line['type'].':'.(int) $line['id'];
            $qty = (string) ($line['qty'] ?? '1');
            $base = $bases[$key] ?? null;

            if ($base === null) {
                $out[$key] = null;

                continue;
            }

            $out[$key] = $this->priceOne($base, $metas[$key], $qty, $ctx, $promos);
        }

        return $out;
    }

    public function priceSellable(string $type, int $id, PricingContext $ctx, string $qty = '1'): ?UnitPrice
    {
        return $this->priceCatalog([['type' => $type, 'id' => $id, 'qty' => $qty]], $ctx)[$type.':'.$id] ?? null;
    }

    /**
     * Owning product ids for a set of sellables — audit entity hints for
     * commercial broadcasts without re-running any pricing math (§35).
     *
     * @param  list<array{type: string, id: int}>  $pairs
     * @return array<string, int> keyed "type:id"
     */
    public function productIds(array $pairs): array
    {
        return array_map(
            static fn (array $meta): int => $meta['product_id'],
            $this->loadMeta($pairs),
        );
    }

    /**
     * Authoritative multi-line quote (§22) — the single commercial result
     * shape shared by cart validation, previews and (from V6) checkout.
     *
     * @param  list<array{type: string, id: int, qty: string}>  $lines
     */
    public function quote(array $lines, PricingContext $ctx): QuoteResult
    {
        $cards = $this->priceCatalog($lines, $ctx);

        $quoteLines = [];
        $subtotalMinor = 0;
        $effectiveSubtotalMinor = 0;
        $lineApplied = false;
        $lineHasExclusive = false;
        $rejected = [];

        foreach ($lines as $line) {
            $key = $line['type'].':'.(int) $line['id'];
            $card = $cards[$key] ?? null;

            if ($card === null) {
                // §06: unpriced sellables cannot enter a commercial total.
                throw new ApiException(422, 'NOT_PURCHASABLE', __('pricing.errors.NOT_PURCHASABLE'));
            }

            $qty = (string) ($line['qty'] ?? '1');
            $lineBase = $this->scale($card->baseMinor, $qty);
            $lineFinal = $this->scale($card->finalMinor, $qty);

            $subtotalMinor += $lineBase;
            $effectiveSubtotalMinor += $lineFinal;
            $lineApplied = $lineApplied || $card->promotionId !== null;

            foreach ($card->applied as $note) {
                $lineHasExclusive = $lineHasExclusive || ! empty($note['exclusive']);
            }

            $rejected = array_merge($rejected, $card->rejected);

            $quoteLines[] = [
                'sellable_type' => $line['type'],
                'sellable_id' => (int) $line['id'],
                'quantity' => $qty,
                'unit_base_minor' => $card->baseMinor,
                'unit_final_minor' => $card->finalMinor,
                'base_total_minor' => $lineBase,
                'line_discount_minor' => $lineBase - $lineFinal,
                'line_total_minor' => $lineFinal,
                'price_list_id' => $card->priceListId,
                'price_list_code' => $card->priceListCode,
                'promotion_id' => $card->promotionId,
                'promotion_reference' => $card->promotionReference,
                'tier' => $card->tier,
                'applied' => $card->applied,
            ];
        }

        // — cart scope: one winning cart promotion (§16) + coupon (§18) —

        $couponResult = null;
        $couponMinor = 0;

        if ($ctx->couponCode !== null) {
            $couponResult = $this->coupons->validate($ctx->couponCode, $effectiveSubtotalMinor, $ctx);
            $couponMinor = $couponResult['valid'] ? $couponResult['discount_minor'] : 0;
        }

        $promos = $this->promotions->livePromotions($ctx->at);
        $qualifyingQty = ['total' => $this->totalQuantity($lines)];

        $cart = $this->promotions->resolveCart(
            $promos->filter(fn ($p): bool => $p->benefits->contains(fn ($b): bool => ! $b->type->isLineLevel())),
            $ctx,
            $effectiveSubtotalMinor,
            $qualifyingQty,
            $lineHasExclusive,
            $lineApplied,
            $couponMinor > 0,
        );

        $rejected = array_merge($rejected, $cart['rejected']);

        $cartMoney = 0;
        $appliedCart = [];

        if ($cart['applied'] !== null) {
            $cartMoney = min($cart['applied']['amount_minor'], $effectiveSubtotalMinor);
            $appliedCart[] = [
                'kind' => 'promotion',
                'id' => $cart['applied']['promotion_id'],
                'reference' => $cart['applied']['promotion_reference'],
                'benefit_type' => $cart['applied']['benefit_type'],
                'amount_minor' => $cartMoney,
            ];
        }

        if ($couponMinor > 0) {
            // Sequential clamp: cart-level money never exceeds what remains.
            $couponMinor = min($couponMinor, $effectiveSubtotalMinor - $cartMoney);
        }

        $cartDiscountMinor = $cartMoney + $couponMinor;

        // — §23 allocation across the eligible line totals —

        $allocations = $this->allocate($cartDiscountMinor, array_column($quoteLines, 'line_total_minor'));

        foreach ($quoteLines as $index => &$quoteLine) {
            $quoteLine['cart_discount_minor'] = $allocations[$index];
            $quoteLine['line_total_minor'] -= $allocations[$index];
            $quoteLine['breakdown'] = [
                'line_discount_minor' => $quoteLine['line_discount_minor'],
                'cart_allocation_minor' => $allocations[$index],
            ];
        }
        unset($quoteLine);

        $netMinor = array_sum(array_column($quoteLines, 'line_total_minor'));
        $discountMinor = $subtotalMinor - $netMinor;

        // — §21 configured tax on the net commercial total —

        $taxBreakdown = $this->tax->breakdown($netMinor, $ctx->at);
        $totalMinor = $taxBreakdown['adds_to_total']
            ? $netMinor + $taxBreakdown['tax_minor']
            : $netMinor;

        $ttl = (int) config('lumex.pricing.quote_ttl_minutes', 30);

        return new QuoteResult(
            lines: $quoteLines,
            subtotalMinor: $subtotalMinor,
            discountMinor: max(0, $discountMinor),
            totalMinor: $totalMinor,
            tax: $taxBreakdown,
            coupon: $couponResult === null ? null : [
                'code' => $ctx->couponCode,
                'valid' => $couponResult['valid'],
                'reason' => $couponResult['reason'],
                'discount_minor' => $couponMinor,
                'benefit_type' => $couponResult['benefit_type'],
            ],
            currency: config('lumex.pricing.currency', 'AMD'),
            pricingRevision: PricingRevision::current(),
            appliedCart: $appliedCart,
            rejected: $rejected,
            expiresAt: $ctx->at->addMinutes($ttl)->toIso8601String(),
        );
    }

    /**
     * Single-sellable pipeline after base resolution: promotions → tier →
     * lattice (§05). Never called with an unresolved base (§06).
     *
     * @param  array{minor: int, currency: string, list_id: int|null, list_code: string|null}  $base
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     */
    private function priceOne(array $base, array $meta, string $qty, PricingContext $ctx, Collection $promos): UnitPrice
    {
        $baseMinor = $base['minor'];

        $line = $this->promotions->resolveLine($promos, $meta, $ctx, $qty, $baseMinor);
        $applied = $line['applied'];
        $current = $applied === null ? $baseMinor : $applied['final_minor'];

        $tier = $this->lists->volumeTier(
            $qty,
            $ctx,
            $meta['product_id'],
            $meta['variant_id'],
            $base['list_id'],
        );

        $tierNote = null;

        if ($tier !== null) {
            $tiered = $this->applyTier($tier, $current);

            if ($tiered !== null) {
                $tierNote = $tier + ['previous_minor' => $current];
                $current = $tiered;
            } else {
                // Tier produced no real reduction — record it, keep the price.
                $tier = null;
            }
        }

        $final = $current; // promo/tier outputs are already lattice-rounded (§05);
        // an undiscounted base price keeps its stored value untouched.

        $scheduled = $applied === null
            ? $this->promotions->scheduledTeaser($promos, $meta, $ctx, $qty, $baseMinor)
            : null;

        $source = $applied !== null
            ? $this->sourceOf($applied['promotion'], $meta)
            : ($base['list_id'] !== null ? 'price_list' : 'none');

        $appliedNotes = $applied === null ? [] : [[
            'kind' => 'promotion',
            'id' => $applied['promotion_id'],
            'detail' => $applied['benefit_type'],
            'exclusive' => $applied['promotion']->is_exclusive,
        ]];

        if ($tierNote !== null) {
            $appliedNotes[] = ['kind' => 'volume_tier', 'id' => $tierNote['tier_id'], 'detail' => 'ladder'];
        }

        return new UnitPrice(
            baseMinor: $baseMinor,
            finalMinor: $final,
            currency: (string) $base['currency'],
            priceListId: $base['list_id'],
            priceListCode: $base['list_code'],
            promotionId: $applied['promotion_id'] ?? $scheduled['promotion_id'] ?? null,
            promotionReference: $applied['promotion_reference'] ?? $scheduled['reference'] ?? null,
            source: $source,
            status: $applied !== null || $tier !== null ? 'active' : ($scheduled !== null ? 'scheduled' : 'none'),
            startsAt: $applied['promotion']->starts_at ?? $scheduled['starts_at'] ?? null,
            endsAt: $applied['promotion']->ends_at ?? $scheduled['ends_at'] ?? null,
            tier: $tier,
            scheduled: $scheduled === null ? null : [
                'promotionId' => (string) $scheduled['promotion_id'],
                'expectedMinor' => $scheduled['expected_minor'],
                'startsAt' => $scheduled['starts_at']?->toIso8601String(),
                'endsAt' => $scheduled['ends_at']?->toIso8601String(),
            ],
            applied: $appliedNotes,
            rejected: $line['rejected'],
        );
    }

    /** Whole-line tier application with the client's strict-discount guards. */
    private function applyTier(array $tier, int $currentMinor): ?int
    {
        $base = Money::fromMinorUnits($currentMinor);

        $candidate = match (true) {
            $tier['unit_price_minor'] !== null => Money::fromMinorUnits((int) $tier['unit_price_minor'])->onLattice(),
            $tier['percent'] !== null && $tier['percent'] > 0 => $base
                ->subtract($base->percentOf(((int) $tier['percent']) * 100))
                ->onLattice(),
            default => null,
        };

        if ($candidate === null) {
            return null;
        }

        $value = $candidate->minorUnits;

        return ($value > 0 && $value < $currentMinor) ? $value : null;
    }

    /**
     * Deterministic §23 allocation: proportional floor, then the remainder is
     * distributed one minor unit at a time to the largest lines first (ties
     * by line order). Totals reconcile exactly; lines never go negative.
     *
     * @param  list<int>  $lineTotals
     * @return list<int>
     */
    private function allocate(int $discountMinor, array $lineTotals): array
    {
        $base = array_fill(0, count($lineTotals), 0);
        $sum = array_sum($lineTotals);

        if ($discountMinor <= 0 || $sum <= 0) {
            return $base;
        }

        $discountMinor = min($discountMinor, $sum);
        $assigned = 0;

        foreach ($lineTotals as $i => $total) {
            $share = intdiv($discountMinor * $total, $sum);
            $share = min($share, $total);
            $base[$i] = $share;
            $assigned += $share;
        }

        $remainder = $discountMinor - $assigned;
        $order = array_keys($lineTotals);

        // Largest lines absorb the remainder first; ties by line order.
        usort($order, fn (int $a, int $b): int => $lineTotals[$b] <=> $lineTotals[$a]);

        foreach ($order as $i) {
            if ($remainder <= 0) {
                break;
            }
            if ($base[$i] < $lineTotals[$i]) {
                $base[$i]++;
                $remainder--;
            }
        }

        return $base;
    }

    /** unit_minor × qty → integer minor units, half-up, one rounding only. */
    private function scale(int $unitMinor, string $qty): int
    {
        $scaled = (int) Qty::mul($qty, '1000'); // qty is decimal(14,3)
        $product = $unitMinor * $scaled;
        $quotient = intdiv($product, 1000);
        $remainder = $product % 1000;

        return $quotient + ($remainder * 2 >= 1000 ? 1 : 0);
    }

    private function totalQuantity(array $lines): string
    {
        $total = '0';

        foreach ($lines as $line) {
            $total = Qty::add($total, (string) ($line['qty'] ?? '1'));
        }

        return $total;
    }

    /**
     * Sellable metadata needed for promotion targeting, in one or two queries.
     *
     * @param  list<array{type: string, id: int}>  $pairs
     * @return array<string, array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}>
     */
    private function loadMeta(array $pairs): array
    {
        $productIds = [];
        $variantIds = [];

        foreach ($pairs as $pair) {
            if ($pair['type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variantIds[] = $pair['id'];
            } else {
                $productIds[] = $pair['id'];
            }
        }

        /** @var array<int, Product> $products */
        $products = $productIds === []
            ? []
            : Product::query()->whereIn('id', $productIds)->get()->keyBy('id')->all();

        /** @var array<int, ProductVariant> $variants */
        $variants = $variantIds === []
            ? []
            : ProductVariant::query()->with('product')->whereIn('id', $variantIds)->get()->keyBy('id')->all();

        $meta = [];

        foreach ($pairs as $pair) {
            $key = $pair['type'].':'.$pair['id'];

            if ($pair['type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variant = $variants[$pair['id']] ?? null;
                $product = $variant?->product;

                $meta[$key] = [
                    'product_id' => (int) ($product?->id ?? 0),
                    'variant_id' => $variant === null ? null : (int) $variant->id,
                    'category_id' => $product?->category_id === null ? null : (int) $product->category_id,
                    'brand_id' => $product?->brand_id === null ? null : (int) $product->brand_id,
                ];
            } else {
                $product = $products[$pair['id']] ?? null;

                $meta[$key] = [
                    'product_id' => (int) ($product?->id ?? 0),
                    'variant_id' => null,
                    'category_id' => $product?->category_id === null ? null : (int) $product->category_id,
                    'brand_id' => $product?->brand_id === null ? null : (int) $product->brand_id,
                ];
            }
        }

        return $meta;
    }

    /** PricingSummary source per the client vocabulary (§27). */
    private function sourceOf(Promotion $promotion, array $meta): string
    {
        $rank = null;

        foreach ($promotion->targets as $target) {
            if ($target->is_exclusion) {
                continue;
            }

            $applies = match ($target->target_type->value) {
                'product' => $meta['product_id'] === (int) $target->target_id,
                'variant' => $meta['variant_id'] === (int) $target->target_id,
                'category' => $meta['category_id'] === (int) $target->target_id,
                'brand' => $meta['brand_id'] === (int) $target->target_id,
                default => false,
            };

            if ($applies) {
                $candidate = $target->target_type->precedenceRank();
                $rank = $rank === null ? $candidate : min($rank, $candidate);
            }
        }

        return match ($rank) {
            0 => 'product',
            1 => 'category',
            2 => 'brand',
            default => 'product',
        };
    }
}
