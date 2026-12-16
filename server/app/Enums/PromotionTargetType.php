<?php

namespace App\Enums;

/**
 * What a promotion targets (Backend V5 §14).
 *
 * Product-level discounts and category/brand promo rules from the V1 client
 * contract collapse into the same target concept; customer_group targets scope
 * a campaign to wholesale/VIP audiences (§08). Exclusions are stored as the
 * same rows flipped with is_exclusion — evaluation is always
 * "any non-excluded target matches".
 */
enum PromotionTargetType: string
{
    case Product = 'product';
    case Variant = 'variant';
    case Category = 'category';
    case Brand = 'brand';
    case CustomerGroup = 'customer_group';

    /** Sellable-scoped targets participate in product eligibility (§14). */
    public function isSellableScoped(): bool
    {
        return in_array($this, [self::Product, self::Variant], true);
    }

    /**
     * Conflict tie-break precedence, mirroring the client contract: product
     * beats category, category beats brand (pricing.ts precedenceRank).
     */
    public function precedenceRank(): int
    {
        return match ($this) {
            self::Product, self::Variant => 0,
            self::Category => 1,
            self::Brand => 2,
            default => 3,
        };
    }

    public function label(): string
    {
        return __('promotions.target_types.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
