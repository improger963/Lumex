<?php

namespace App\Enums;

/**
 * Currencies the platform may transact in.
 *
 * AMD (Armenian Dram) is the commerce default — config('lumex.currency').
 * `minorUnits` is the number of decimal digits of the currency's minor unit;
 * every monetary computation in the app goes through App\Domain\Money, which
 * reads this scale instead of assuming two decimals. Amounts are never
 * represented as floating point anywhere in the stack.
 */
enum Currency: string
{
    case AMD = 'AMD';
    case RUB = 'RUB';
    case USD = 'USD';
    case EUR = 'EUR';

    /** Default commerce currency (Yerevan market). */
    public static function default(): self
    {
        return self::tryFrom((string) config('lumex.currency', self::AMD->value)) ?? self::AMD;
    }

    /** Decimal digits of the minor unit: 1 AMD = 100 luma. */
    public function minorUnits(): int
    {
        return match ($this) {
            default => 2,
        };
    }

    /** Presentation symbol only — formatting/translation stays a frontend concern. */
    public function symbol(): string
    {
        return match ($this) {
            self::AMD => '֏',
            self::RUB => '₽',
            self::USD => '$',
            self::EUR => '€',
        };
    }
}
