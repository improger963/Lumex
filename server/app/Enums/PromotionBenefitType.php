<?php

namespace App\Enums;

/**
 * Typed promotion benefits (Backend V5 §15).
 *
 * Each benefit reads exactly one operand column from promotion_benefits:
 * percent → percent, fixed/subtotal_reduction → amount_minor, sale_price →
 * sale_price_minor. cap_minor clamps any percentage/fixed discount. Line-level
 * benefits (percent/fixed/sale_price) allocate across eligible lines with the
 * deterministic remainder strategy (§23); subtotal_reduction applies at cart
 * level; free_shipping zeroes the shipping line only, never product prices.
 */
enum PromotionBenefitType: string
{
    case Percent = 'percent';                     // percent of eligible line price
    case Fixed = 'fixed';                         // fixed minor-unit reduction per eligible line
    case SalePrice = 'sale_price';                // replace unit price with sale_price_minor
    case SubtotalReduction = 'subtotal_reduction'; // cart-level fixed reduction (§23 allocation)
    case FreeShipping = 'free_shipping';          // shipping benefit, not a price change

    /** Line-level benefits mutate unit prices; cart-level ones do not (§22). */
    public function isLineLevel(): bool
    {
        return in_array($this, [self::Percent, self::Fixed, self::SalePrice], true);
    }

    public function label(): string
    {
        return __('promotions.benefit_types.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
