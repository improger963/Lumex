<?php

namespace App\Enums;

/**
 * Coupon benefit classification (Backend V5 §18).
 *
 * Percent/Fixed reproduce the V1 client coupon contract (computeCouponDiscount
 * reasons stay valid). Promotion means the coupon carries no benefit of its
 * own — it unlocks a linked Promotion through the requires_coupon condition,
 * so the benefit is computed exactly once by the promotion engine (§12).
 */
enum CouponBenefitType: string
{
    case Percent = 'percent';
    case Fixed = 'fixed';
    case FreeShipping = 'free_shipping';
    case Promotion = 'promotion';

    /** Promotion-linked coupons delegate their value to the promotion row. */
    public function isDelegated(): bool
    {
        return $this === self::Promotion;
    }

    public function label(): string
    {
        return __('promotions.coupon_benefit_types.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
