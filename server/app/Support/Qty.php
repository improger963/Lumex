<?php

namespace App\Support;

use InvalidArgumentException;

/**
 * Exact decimal quantity arithmetic (Backend V4 §06 / §07).
 *
 * Inventory quantities are decimal strings at three fractional digits
 * (pieces, meters, m² …). Floats are refused on input — every computation runs
 * through bcmath so the ledger balances never drift. Scale 3 matches the
 * decimal(14,3) columns; values are normalized so "5", "5.0" and "5.000" are
 * one representation.
 */
final class Qty
{
    public const SCALE = 3;

    /** Coerce any accepted input into a normalized decimal string. */
    public static function of(mixed $value): string
    {
        if ($value instanceof \BackedEnum) {
            $value = $value->value;
        }

        if (is_float($value)) {
            // Floats carry binary error; require callers to be explicit.
            throw new InvalidArgumentException('Float quantities are refused; pass a decimal string or int.');
        }

        if (is_int($value)) {
            return number_format((float) $value, self::SCALE, '.', '');
        }

        $string = trim((string) $value);
        if (! preg_match('/^-?\d{1,11}(\.\d{1,6})?$/', $string)) {
            throw new InvalidArgumentException("Quantity [{$string}] is not a valid decimal.");
        }

        return bcadd($string, '0', self::SCALE);
    }

    public static function add(string $a, string $b): string
    {
        return bcadd($a, $b, self::SCALE);
    }

    public static function sub(string $a, string $b): string
    {
        return bcsub($a, $b, self::SCALE);
    }

    public static function mul(string $a, string $b): string
    {
        return bcmul($a, $b, self::SCALE);
    }

    public static function div(string $a, string $b, int $scale = 6): string
    {
        if (bccomp($b, '0', self::SCALE) === 0) {
            throw new InvalidArgumentException('Division by zero quantity.');
        }

        return bcdiv($a, $b, $scale);
    }

    /** -1 / 0 / 1 exactly like bccomp. */
    public static function cmp(string $a, string $b): int
    {
        return bccomp($a, $b, self::SCALE);
    }

    public static function gte(string $a, string $b): bool
    {
        return bccomp($a, $b, self::SCALE) >= 0;
    }

    public static function lte(string $a, string $b): bool
    {
        return bccomp($a, $b, self::SCALE) <= 0;
    }

    public static function gt(string $a, string $b): bool
    {
        return bccomp($a, $b, self::SCALE) === 1;
    }

    public static function isZero(string $a): bool
    {
        return bccomp($a, '0', self::SCALE) === 0;
    }

    public static function isNegative(string $a): bool
    {
        return bccomp($a, '0', self::SCALE) === -1;
    }

    public static function isPositive(string $a): bool
    {
        return bccomp($a, '0', self::SCALE) === 1;
    }

    public static function abs(string $a): string
    {
        return self::isNegative($a) ? bcsub('0', $a, self::SCALE) : $a;
    }

    public static function negate(string $a): string
    {
        return bcsub('0', $a, self::SCALE);
    }

    /** True when the value has no fractional part (indivisible units, §07). */
    public static function isInteger(string $a): bool
    {
        return bccomp($a, bcadd($a, '0', 0), self::SCALE) === 0;
    }

    /** Whole-number ceiling — used by replenishment suggestions (§20). */
    public static function ceil(string $a): string
    {
        $floor = bcadd($a, '0', 0);

        return bccomp($a, $floor, self::SCALE) > 0 ? bcadd($floor, '1', self::SCALE) : $floor;
    }
}
