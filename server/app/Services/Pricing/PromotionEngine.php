<?php

namespace App\Services\Pricing;

use App\Domain\Money;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionConditionType;
use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use App\Models\Category;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\PromotionTarget;
use App\Models\PromotionUsage;
use App\Support\Qty;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Collection;

/**
 * The one authoritative promotion engine (Backend V5 §12 — §17).
 *
 * Discounts, campaigns, promo rules, daily offers and coupon-triggered deals
 * are a single Promotion concept; every commercial consumer asks this engine.
 *
 * Stacking policy (§16), built on the inspected LUMEX client contract and
 * documented decisions for previously undefined cases:
 *  - LINE scope: at most ONE line-level promotion applies per sellable. The
 *    winner is the lowest final unit price (established client rule); ties
 *    break deterministically on (priority asc, target precedence
 *    product/variant > category > brand, id asc). Two line promotions never
 *    stack — that was never existing behavior.
 *  - CART scope: promotions whose benefit is subtotal_reduction or
 *    free_shipping get exactly one winner: lowest priority number, then
 *    largest benefit, then id (undefined in the client, so a conservative
 *    single-winner policy is documented rather than silent combination).
 *  - Line + cart combination is allowed only while BOTH sides are
 *    non-exclusive (is_exclusive flags); an exclusive line promotion rejects
 *    every cart rule and vice versa.
 *  - Coupons combine with line promotions (cart-subtotal semantics, §18/§23)
 *    but never with a second cart-scope monetary benefit — coupon wins, the
 *    cart promotion is rejected with a reason (§16 conservative non-stacking).
 *
 * Effective periods are evaluated directly here (§17) — never job-gated.
 * Every rejection surfaces as a structured reason for §16/§26 explanations.
 */
final class PromotionEngine
{
    /**
     * Memoised category coverage (target id ⇒ set of covered category ids).
     * Rebuilt for every pricing pass, so it can never outlive a tree edit.
     *
     * @var array<int, array<int, true>>
     */
    private array $categoryScope = [];

    /**
     * All promotions that could affect prices at $at, eager-loaded and
     * ordered deterministically (§13 / §17).
     *
     * @return Collection<int, Promotion>
     */
    public function livePromotions(?CarbonImmutable $at = null): Collection
    {
        // New pass ⇒ re-derive category coverage from the live tree.
        $this->categoryScope = [];

        return Promotion::query()
            ->pricable($at)
            ->with(['targets', 'conditions', 'benefits'])
            ->orderBy('priority')
            ->orderBy('id')
            ->get();
    }

    /**
     * Apply the line-scope policy to one sellable's base unit price.
     *
     * @param  Collection<int, Promotion>  $promotions
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     * @return array{applied: array{promotion: Promotion, final_minor: int, discount_minor: int, benefit_type: string}|null, rejected: list<array{kind: string, id: int, reason: string}>}
     */
    public function resolveLine(Collection $promotions, array $meta, PricingContext $ctx, string $qty, int $baseMinor): array
    {
        $rejected = [];
        $wins = [];

        foreach ($promotions as $promotion) {
            /** @var Promotion $promotion */
            $reason = $this->lineRejection($promotion, $meta, $ctx, $qty);
            if ($reason !== null) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => $reason];

                continue;
            }

            $benefit = $promotion->benefits->first(
                fn ($b): bool => $b->type->isLineLevel(),
            );
            if ($benefit === null) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'no_line_benefit'];

                continue;
            }

            $computed = $this->computeLineBenefit($benefit->type->value, $baseMinor, $benefit);
            if ($computed === null) {
                // §15: discounts that reach zero or exceed the base are refused,
                // never clamped to a fake sale (§ client computeDiscountedPrice guard).
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'no_discount'];

                continue;
            }

            $wins[] = [
                'promotion' => $promotion,
                'final_minor' => $computed['final_minor'],
                'discount_minor' => $computed['discount_minor'],
                'benefit_type' => $benefit->type->value,
                'rank' => [
                    $computed['final_minor'],
                    (int) $promotion->priority,
                    $this->bestTargetRank($promotion, $meta, $ctx),
                    (int) $promotion->id,
                ],
            ];
        }

        if ($wins === []) {
            return ['applied' => null, 'rejected' => $rejected];
        }

        // Lowest final price wins (established client rule), then the
        // deterministic tie-break chain above.
        usort($wins, fn (array $a, array $b): int => $a['rank'] <=> $b['rank']);
        $best = array_shift($wins);

        foreach ($wins as $loser) {
            $rejected[] = ['kind' => 'promotion', 'id' => (int) $loser['promotion']->id, 'reason' => 'not_best'];
        }

        unset($best['rank']);
        $best['promotion_id'] = (int) $best['promotion']->id;
        $best['promotion_reference'] = $best['promotion']->reference;

        return ['applied' => $best, 'rejected' => $rejected];
    }

    /**
     * Pick the single cart-scope winner and enforce the line/cart exclusivity
     * matrix (§16). $lineHasExclusive describes whether any line already took
     * an exclusive promotion.
     *
     * @param  Collection<int, Promotion>  $promotions
     * @param  array<string, mixed>|null  $coupon  for requires_coupon conditions
     * @return array{applied: array{promotion: Promotion, benefit_type: string, amount_minor: int}|null, rejected: list<array{kind: string, id: int, reason: string}>}
     */
    public function resolveCart(
        Collection $promotions,
        PricingContext $ctx,
        int $eligibleSubtotalMinor,
        array $qualifyingQty,
        bool $lineHasExclusive,
        bool $lineApplied,
        bool $couponApplied,
    ): array {
        $rejected = [];
        $wins = [];

        foreach ($promotions as $promotion) {
            /** @var Promotion $promotion */
            $benefit = $promotion->benefits->first(
                fn ($b): bool => ! $b->type->isLineLevel(),
            );
            if ($benefit === null) {
                continue; // line-scope only — handled in resolveLine()
            }

            $effective = $promotion->effectiveStatus($ctx->at);
            if ($effective !== PromotionStatus::Active) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'not_active'];

                continue;
            }

            if ($lineHasExclusive || ($promotion->is_exclusive && $lineApplied)) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'exclusive'];

                continue;
            }

            if ($couponApplied && $benefit->type === PromotionBenefitType::SubtotalReduction) {
                // Conservative §16: one monetary cart benefit per quote.
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'coupon_conflict'];

                continue;
            }

            foreach ($promotion->conditions as $condition) {
                $reason = $this->conditionRejection($condition->type->value, $condition->operand, $ctx, $eligibleSubtotalMinor, $qualifyingQty);
                if ($reason !== null) {
                    $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => $reason];

                    continue 2;
                }
            }

            if (! $promotion->hasCapacity($this->customerUses($promotion, $ctx))) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'capacity'];

                continue;
            }

            $amount = match ($benefit->type) {
                PromotionBenefitType::SubtotalReduction => min(
                    max(0, (int) $benefit->amount_minor),
                    $benefit->cap_minor !== null ? max(0, (int) $benefit->cap_minor) : $eligibleSubtotalMinor,
                    $eligibleSubtotalMinor,
                ),
                default => 0, // free_shipping: recorded, applied by V6 to the shipping line
            };

            if ($amount === 0 && $benefit->type === PromotionBenefitType::SubtotalReduction) {
                $rejected[] = ['kind' => 'promotion', 'id' => (int) $promotion->id, 'reason' => 'no_discount'];

                continue;
            }

            $wins[] = [
                'promotion' => $promotion,
                'benefit_type' => $benefit->type->value,
                'amount_minor' => $amount,
                'rank' => [(int) $promotion->priority, -$amount, (int) $promotion->id],
            ];
        }

        if ($wins === []) {
            return ['applied' => null, 'rejected' => $rejected];
        }

        usort($wins, fn (array $a, array $b): int => $a['rank'] <=> $b['rank']);
        $best = array_shift($wins);

        foreach ($wins as $loser) {
            $rejected[] = ['kind' => 'promotion', 'id' => (int) $loser['promotion']->id, 'reason' => 'not_best'];
        }

        unset($best['rank']);
        $best['promotion_id'] = (int) $best['promotion']->id;
        $best['promotion_reference'] = $best['promotion']->reference;

        return ['applied' => $best, 'rejected' => $rejected];
    }

    /**
     * "From" teaser for the earliest starting scheduled line promotion — the
     * server mirror of the client's scheduled PricingSummary (§17 / §27).
     *
     * @param  Collection<int, Promotion>  $promotions
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     * @return array{promotion_id: int, reference: string, expected_minor: int, starts_at: CarbonImmutable|null, ends_at: CarbonImmutable|null}|null
     */
    public function scheduledTeaser(Collection $promotions, array $meta, PricingContext $ctx, string $qty, int $baseMinor): ?array
    {
        $best = null;

        foreach ($promotions as $promotion) {
            if ($promotion->effectiveStatus($ctx->at) !== PromotionStatus::Scheduled) {
                continue;
            }

            if ($promotion->starts_at !== null && ($best === null || $promotion->starts_at < $best['starts_at'])) {
                if (! $this->targetsMatch($promotion, $meta, $ctx)) {
                    continue;
                }

                $benefit = $promotion->benefits->first(fn ($b): bool => $b->type->isLineLevel());
                if ($benefit === null) {
                    continue;
                }

                $computed = $this->computeLineBenefit($benefit->type->value, $baseMinor, $benefit);
                if ($computed === null) {
                    continue;
                }

                $best = [
                    'promotion_id' => (int) $promotion->id,
                    'reference' => $promotion->reference,
                    'expected_minor' => $computed['final_minor'],
                    'starts_at' => $promotion->starts_at,
                    'ends_at' => $promotion->ends_at,
                ];
            }
        }

        return $best;
    }

    /**
     * Line-scope eligibility for one promotion; null means "eligible".
     *
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     */
    private function lineRejection(Promotion $promotion, array $meta, PricingContext $ctx, string $qty): ?string
    {
        $effective = $promotion->effectiveStatus($ctx->at);
        if ($effective !== PromotionStatus::Active) {
            return 'not_active';
        }

        if (! $this->targetsMatch($promotion, $meta, $ctx)) {
            return 'not_targeted';
        }

        if (! $promotion->benefits->contains(fn ($b): bool => $b->type->isLineLevel())
            && ! $promotion->benefits->isEmpty()) {
            return 'cart_scope';
        }

        foreach ($promotion->conditions as $condition) {
            // Cart-value conditions are evaluated across the whole quote in
            // resolveCart(); at unit scope they are not (yet) decidable.
            if ($condition->type === PromotionConditionType::MinEligibleSubtotal) {
                continue;
            }

            $reason = match ($condition->type) {
                PromotionConditionType::MinQuantity => Qty::gte($qty, (string) $condition->operand_qty) ? null : 'min_quantity',
                PromotionConditionType::CustomerGroup => $ctx->group?->value === $condition->operand_value ? null : 'customer_group',
                PromotionConditionType::RequiresCoupon => $ctx->couponCode === PricingContext::normalize($condition->operand_value) ? null : 'requires_coupon',
                default => 'invalid_condition',
            };
            if ($reason !== null) {
                return $reason;
            }
        }

        if (! $promotion->hasCapacity($this->customerUses($promotion, $ctx))) {
            return 'capacity';
        }

        return null;
    }

    /**
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     */
    private function targetsMatch(Promotion $promotion, array $meta, PricingContext $ctx): bool
    {
        $matched = false;

        foreach ($promotion->targets as $target) {
            if ($target->is_exclusion) {
                if ($this->singleTargetMatches($target, $meta, $ctx)) {
                    return false; // explicit exclusion wins (§14)
                }

                continue;
            }

            if ($this->singleTargetMatches($target, $meta, $ctx)) {
                $matched = true;
            }
        }

        return $matched;
    }

    /**
     * The one targeting predicate (§14): does this target row cover the sellable?
     *
     * Public because the source label the storefront reports has to be derived
     * from exactly the same match the engine applied — a second copy of this
     * comparison would drift the moment a target type changes scope.
     *
     * @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta
     */
    public function targetCovers(PromotionTarget $target, array $meta, PricingContext $ctx): bool
    {
        return $this->singleTargetMatches($target, $meta, $ctx);
    }

    /** @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta */
    private function singleTargetMatches(PromotionTarget $target, array $meta, PricingContext $ctx): bool
    {
        return match ($target->target_type->value) {
            PromotionTargetType::Product->value => $meta['product_id'] === (int) $target->target_id,
            PromotionTargetType::Variant->value => $meta['variant_id'] === (int) $target->target_id,
            // A category selection means its whole branch (§05), the same scope
            // the catalog uses: a product filed under a subcategory of the
            // targeted category is targeted too (inclusion and exclusion).
            PromotionTargetType::Category->value => $meta['category_id'] !== null
                && isset($this->categoryScopeFor((int) $target->target_id)[$meta['category_id']]),
            PromotionTargetType::Brand->value => $meta['brand_id'] === (int) $target->target_id,
            // customer_group targets are string-scoped through target_key (§08).
            PromotionTargetType::CustomerGroup->value => $ctx->group !== null && $ctx->group->value === $target->target_key,
            default => false,
        };
    }

    /**
     * Category ids covered by one category target (self + descendants), walked
     * once per target per pricing pass and reused for every sellable.
     *
     * @return array<int, true>
     */
    private function categoryScopeFor(int $targetId): array
    {
        if (! isset($this->categoryScope[$targetId])) {
            $this->categoryScope[$targetId] = array_fill_keys(Category::subtreeIds([$targetId]), true);
        }

        return $this->categoryScope[$targetId];
    }

    /** @param  array{product_id: int, variant_id: int|null, category_id: int|null, brand_id: int|null}  $meta */
    private function bestTargetRank(Promotion $promotion, array $meta, PricingContext $ctx): int
    {
        $rank = 9;

        foreach ($promotion->targets as $target) {
            if (! $target->is_exclusion && $this->singleTargetMatches($target, $meta, $ctx)) {
                $rank = min($rank, $target->target_type->precedenceRank());
            }
        }

        return $rank;
    }

    /**
     * Deterministic line benefit (§15). Returns null when the benefit does not
     * actually produce a discount (>0 and < base, per the client contract).
     *
     * @return array{final_minor: int, discount_minor: int}|null
     */
    private function computeLineBenefit(string $type, int $baseMinor, PromotionBenefit $benefit): ?array
    {
        $base = Money::fromMinorUnits($baseMinor);

        $final = match ($type) {
            PromotionBenefitType::Percent->value => $base
                ->subtract($base->percentOf(((int) $benefit->percent) * 100))
                ->onLattice(),
            PromotionBenefitType::Fixed->value => $base->subtract(Money::fromMinorUnits(max(0, (int) $benefit->amount_minor)))->onLattice(),
            PromotionBenefitType::SalePrice->value => $benefit->sale_price_minor !== null
                ? Money::fromMinorUnits((int) $benefit->sale_price_minor)->onLattice()
                : null,
            default => null,
        };

        if ($final === null) {
            return null;
        }

        $discount = $baseMinor - $final->minorUnits;

        if ($benefit->cap_minor !== null && $type !== PromotionBenefitType::SalePrice->value) {
            if ($discount > (int) $benefit->cap_minor) {
                $discount = max(0, (int) $benefit->cap_minor);
                $final = Money::fromMinorUnits($baseMinor - $discount);
            }
        }

        // §15 guards: no negative/zero final prices, discounts only lower the
        // base — an "offer" at or above base is not a discount at all.
        if ($discount <= 0 || $final->minorUnits <= 0) {
            return null;
        }

        return ['final_minor' => $final->minorUnits, 'discount_minor' => $discount];
    }

    /** Unified rejection reason for cart-scope conditions; null = satisfied. */
    private function conditionRejection(
        string $type,
        int|string|null $operand,
        PricingContext $ctx,
        int $eligibleSubtotalMinor,
        array $qualifyingQty,
    ): ?string {
        return match ($type) {
            PromotionConditionType::MinQuantity->value => Qty::gte((string) ($qualifyingQty['total'] ?? '0'), (string) $operand) ? null : 'min_quantity',
            PromotionConditionType::MinEligibleSubtotal->value => $eligibleSubtotalMinor >= (int) $operand ? null : 'min_subtotal',
            PromotionConditionType::RequiresCoupon->value => $ctx->couponCode === PricingContext::normalize((string) $operand) ? null : 'requires_coupon',
            PromotionConditionType::CustomerGroup->value => $ctx->group?->value === (string) $operand ? null : 'customer_group',
            default => 'invalid_condition',
        };
    }

    /** Per-customer usage recheck source of truth (§19-style history counts). */
    private function customerUses(Promotion $promotion, PricingContext $ctx): ?int
    {
        if ($promotion->per_customer_limit === null) {
            return null;
        }

        return PromotionUsage::query()
            ->where('promotion_id', (int) $promotion->id)
            ->where('user_id', $ctx->userId())
            ->count();
    }
}
