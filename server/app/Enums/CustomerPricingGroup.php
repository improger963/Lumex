<?php

namespace App\Enums;

/**
 * Commercial customer pricing groups (Backend V5 §08 / §10).
 *
 * Deliberately separate from RBAC roles: being a wholesale customer is a
 * commercial classification granted and revoked by authorized staff and
 * audited, never a permission. Values match the V1 client contract
 * (`CustomerRecord.group`) so storefront and server agree on semantics.
 */
enum CustomerPricingGroup: string
{
    case Wholesale = 'wholesale';
    case Vip = 'vip';

    public function label(): string
    {
        return __('pricing.pricing_groups.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
