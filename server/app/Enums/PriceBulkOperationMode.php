<?php

namespace App\Enums;

/**
 * Bulk price operation modes (Backend V5 §30).
 *
 * All modes funnel through the same PricingEngine rounding rule (nearest
 * 10 AMD), so a percent adjustment can never produce an off-lattice price.
 * SetPrice assigns an explicit minor-unit target; the adjust modes operate on
 * each sellable's current price; round modes only re-round existing values.
 */
enum PriceBulkOperationMode: string
{
    case SetPrice = 'set_price';
    case PercentAdjust = 'percent_adjust';
    case FixedAdjust = 'fixed_adjust';
    case RoundUp = 'round_up';
    case RoundDown = 'round_down';

    /** Modes whose operand is a percent value. */
    public function usesPercentOperand(): bool
    {
        return $this === self::PercentAdjust;
    }

    public function label(): string
    {
        return __('pricing.bulk_modes.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
