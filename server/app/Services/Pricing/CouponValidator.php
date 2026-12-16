<?php

namespace App\Services\Pricing;

use App\Domain\Money;
use App\Enums\CouponBenefitType;
use App\Enums\CouponReservationStatus;
use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\CouponReservation;
use Carbon\CarbonImmutable;

/**
 * Pure coupon validation and benefit math (Backend V5 §18).
 *
 * Reproduces the V1 client reasons vocabulary exactly — invalid, not_started,
 * expired, min_subtotal, usage_limit, per_user_limit — so the storefront
 * messages carry over unchanged, plus `group` for §08-scoped coupons. This
 * class never writes: consumption lives behind the §19 reservation boundary
 * (V6 checkout), and callers such as /coupons/validate and the quote engine
 * share this one implementation.
 *
 * Promotion-linked coupons (benefit_type=promotion) carry no direct discount;
 * their effect flows through PromotionEngine's requires_coupon condition, so
 * the benefit is still computed exactly once (§12).
 */
final class CouponValidator
{
    /**
     * @return array{coupon: Coupon|null, valid: bool, reason: string|null, discount_minor: int, benefit_type: string|null}
     */
    public function validate(
        string $rawCode,
        int $subtotalMinor,
        PricingContext $ctx,
    ): array {
        $code = PricingContext::normalize($rawCode);
        $invalid = ['coupon' => null, 'valid' => false, 'reason' => 'invalid', 'discount_minor' => 0, 'benefit_type' => null];

        if ($code === null) {
            return $invalid;
        }

        /** @var Coupon|null $coupon */
        $coupon = Coupon::query()->lookup($code)->first();
        if ($coupon === null || ! $coupon->is_active) {
            // Uniform response for missing and inactive codes (§18 anti-enumeration).
            return $invalid;
        }

        $at = $ctx->at;

        if ($coupon->starts_at !== null && $coupon->starts_at > $at) {
            return $this->refuse($coupon, 'not_started');
        }

        if ($coupon->expires_at !== null && $coupon->expires_at <= $at) {
            return $this->refuse($coupon, 'expired');
        }

        if ($coupon->customer_group !== null && $ctx->group?->value !== $coupon->customer_group) {
            return $this->refuse($coupon, 'group');
        }

        if ($coupon->min_subtotal_minor !== null && $subtotalMinor < (int) $coupon->min_subtotal_minor) {
            return $this->refuse($coupon, 'min_subtotal');
        }

        if ($coupon->usage_limit !== null && $coupon->used_count >= $coupon->usage_limit) {
            return $this->refuse($coupon, 'usage_limit');
        }

        if ($coupon->per_user_limit !== null && $ctx->userId() !== null) {
            $used = $this->customerUses($coupon, (int) $ctx->userId(), $at);
            if ($used >= $coupon->per_user_limit) {
                return $this->refuse($coupon, 'per_user_limit');
            }
        }

        $discount = $this->benefitMinor($coupon, $subtotalMinor);

        return [
            'coupon' => $coupon,
            'valid' => true,
            'reason' => null,
            'discount_minor' => $discount,
            'benefit_type' => $coupon->benefit_type?->value,
        ];
    }

    /** Percent/fixed benefit with the client's cap-at-subtotal rule (§18). */
    private function benefitMinor(Coupon $coupon, int $subtotalMinor): int
    {
        if ($coupon->benefit_type === null || $coupon->benefit_type->isDelegated()) {
            return 0; // promotion-linked: PromotionEngine produces the benefit
        }

        $raw = match ($coupon->benefit_type) {
            CouponBenefitType::Percent => Money::fromMinorUnits($subtotalMinor)
                ->percentOf(((int) $coupon->percent) * 100)
                ->minorUnits,
            CouponBenefitType::Fixed => max(0, (int) $coupon->amount_minor),
            CouponBenefitType::FreeShipping => 0, // shipping benefit: applied at V6 delivery costing
            CouponBenefitType::Promotion => 0,
        };

        if ($coupon->cap_minor !== null) {
            $raw = min($raw, max(0, (int) $coupon->cap_minor));
        }

        return min($raw, $subtotalMinor);
    }

    /**
     * Uses a customer actually has: counted redemptions plus live holds.
     * Expired reservations release their hold without a sweeper (§19).
     */
    private function customerUses(Coupon $coupon, int $userId, CarbonImmutable $at): int
    {
        $redemptions = CouponRedemption::query()
            ->where('coupon_id', (int) $coupon->id)
            ->where('user_id', $userId)
            ->count();

        $holds = CouponReservation::query()
            ->where('coupon_id', (int) $coupon->id)
            ->where('user_id', $userId)
            ->where('status', CouponReservationStatus::Reserved->value)
            ->where('expires_at', '>', $at)
            ->count();

        return $redemptions + $holds;
    }

    private function refuse(Coupon $coupon, string $reason): array
    {
        return [
            'coupon' => $coupon,
            'valid' => false,
            'reason' => $reason,
            'discount_minor' => 0,
            'benefit_type' => $coupon->benefit_type?->value,
        ];
    }
}
