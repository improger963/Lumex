<?php

namespace App\Enums;

/**
 * Price list classification (Backend V5 §07).
 *
 * Retail is the store default mirror of the base price; wholesale and VIP map
 * to the customer pricing groups (§08); Customer lists are per-account
 * negotiated lists attached through customer_pricing_assignments. Selection
 * between overlapping lists is deterministic: priority first, then id (§07).
 */
enum PriceListType: string
{
    case Retail = 'retail';
    case Wholesale = 'wholesale';
    case Vip = 'vip';
    case Customer = 'customer';

    /** Lists whose eligibility derives from a customer pricing assignment. */
    public function requiresAssignment(): bool
    {
        return in_array($this, [self::Wholesale, self::Vip, self::Customer], true);
    }

    public function label(): string
    {
        return __('pricing.price_list_types.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
