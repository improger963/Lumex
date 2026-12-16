<?php

namespace App\Enums;

/**
 * Typed promotion conditions (Backend V5 §14).
 *
 * Every condition maps to exactly one typed operand column — quantity to
 * operand_qty, money to operand_minor, codes/groups to operand_value. There
 * is deliberately no expression field: administrators never write code and the
 * engine never executes stored strings as logic (§14).
 */
enum PromotionConditionType: string
{
    case MinQuantity = 'min_quantity';                   // eligible line quantity >= operand_qty
    case MinEligibleSubtotal = 'min_eligible_subtotal';  // eligible subtotal >= operand_minor
    case RequiresCoupon = 'requires_coupon';             // normalized code == operand_value
    case CustomerGroup = 'customer_group';               // group == operand_value (§08)

    /** Which migration column carries this condition's operand. */
    public function operandColumn(): string
    {
        return match ($this) {
            self::MinQuantity => 'operand_qty',
            self::MinEligibleSubtotal => 'operand_minor',
            self::RequiresCoupon, self::CustomerGroup => 'operand_value',
        };
    }

    public function label(): string
    {
        return __('promotions.condition_types.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
