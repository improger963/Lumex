<?php

namespace App\Domain;

use App\Enums\Currency;
use InvalidArgumentException;

/**
 * Immutable monetary value stored as an integer count of minor units.
 *
 * The single authority for money arithmetic in the LUMEX backend
 * (docs/backend/DATABASE_CONVENTIONS.md §5): amounts are integer luma
 * (1 AMD = 100 luma), every computation is integer/string based, and
 * floating point never touches an authoritative value. Construction from a
 * decimal *string* is exact; construction from a float is refused.
 *
 * This is the tool Backend V2 uses for pricing, cart totals, order
 * snapshots, finance and refunds — not a business module.
 */
final class Money
{
    /**
     * The LUMEX price lattice (Backend V5 §05): displayed unit prices snap to
     * the nearest 10 AMD — 1000 luma. Single definition on purpose; the
     * pricing engine is the only caller that may round prices.
     */
    public const PRICE_LATTICE_MINOR = 1000;

    private function __construct(
        public readonly int $minorUnits,
        public readonly Currency $currency,
    ) {}

    public static function fromMinorUnits(int $minorUnits, ?Currency $currency = null): self
    {
        return new self($minorUnits, $currency ?? Currency::default());
    }

    /**
     * Exact decimal string → minor units. Accepts an optional ISO 4217 code
     * as the second argument; never pass a float.
     *
     * @throws InvalidArgumentException on a malformed amount
     */
    public static function fromString(string $amount, ?Currency $currency = null): self
    {
        $currency ??= Currency::default();

        $amount = trim($amount);

        if (preg_match('/^(-?)(\d+)(?:\.(\d{1,9}))?$/', $amount, $m) !== 1) {
            throw new InvalidArgumentException("Money must be a decimal string, got [{$amount}].");
        }

        [, $sign, $whole, $fraction] = array_pad($m, 4, '');

        $scale = $currency->minorUnits();

        if (strlen($fraction) > $scale) {
            throw new InvalidArgumentException(
                "Amount [{$amount}] exceeds the {$scale}-decimal precision of {$currency->value}.",
            );
        }

        $units = (int) $whole * (10 ** $scale) + (int) str_pad($fraction, $scale, '0');

        return new self($m[1] === '-' ? -$units : $units, $currency);
    }

    /** Optional ISO code suffix, e.g. "1250.00 AMD". */
    public function toString(bool $withCurrency = false): string
    {
        $scale = $this->currency->minorUnits();
        $sign = $this->minorUnits < 0 ? '-' : '';
        $abs = (string) abs($this->minorUnits);
        $whole = str_pad(substr($abs, 0, strlen($abs) - $scale) ?: '0', 1, '0', STR_PAD_LEFT);
        $fraction = $scale > 0 ? substr(str_pad($abs, $scale + 1, '0', STR_PAD_LEFT), -$scale) : '';

        $decimal = $fraction === '' ? $whole : "{$whole}.{$fraction}";

        return $withCurrency ? "{$sign}{$decimal} {$this->currency->value}" : "{$sign}{$decimal}";
    }

    /** JSON-safe representation: integer minor units plus the currency code. */
    public function json(): array
    {
        return [
            'amount' => $this->minorUnits,
            'currency' => $this->currency->value,
        ];
    }

    /** Integer division truncates toward zero; the remainder is returned separately. */
    public function divide(int $divisor): array
    {
        if ($divisor === 0) {
            throw new InvalidArgumentException('Cannot divide money by zero.');
        }

        return [
            new self(intdiv($this->minorUnits, $divisor), $this->currency),
            $this->minorUnits % $divisor,
        ];
    }

    /**
     * Integer division that keeps the total: the remainder is distributed,
     * one minor unit at a time, to the leading shares. Splitting 100.00 three
     * ways yields 33.34 + 33.33 + 33.33 — never a lost or invented unit.
     *
     * @return array<int, self>
     */
    public function split(int $parts): array
    {
        if ($parts < 1) {
            throw new InvalidArgumentException('Money cannot be split into fewer than one part.');
        }

        [$share, $remainder] = $this->divide($parts);

        $negative = $this->minorUnits < 0;
        $extra = abs($remainder);
        $minor = $share->minorUnits;

        return array_map(
            fn (int $index) => new self(
                $minor + ($index < $extra ? ($negative ? -1 : 1) : 0),
                $this->currency,
            ),
            array_keys(range(0, $parts - 1)),
        );
    }

    /**
     * Percentage applied with explicit rounding. Percentages are expressed in
     * hundredths of a percent (1250 = 12.50%) so rates survive as integers.
     */
    public function percentOf(int $basisPoints, string $rounding = 'half_up'): self
    {
        $product = $this->minorUnits * $basisPoints;
        $scale = 10_000; // basis points are themselves two-decimal scaled
        $quotient = intdiv($product, $scale);
        $remainder = $product % $scale;

        // Truncation and remainder always follow the sign of the product, so
        // intdiv/% stay exact for negative amounts (refunds, adjustments).
        return match ($rounding) {
            'down' => new self($quotient, $this->currency),
            'up' => new self($remainder === 0 ? $quotient : $quotient + ($product <=> 0), $this->currency),
            default => new self(
                $quotient + (abs($remainder) * 2 >= $scale ? ($product <=> 0) : 0),
                $this->currency,
            ),
        };
    }

    public function multiply(int $factor): self
    {
        return new self($this->minorUnits * $factor, $this->currency);
    }

    public function add(self $other): self
    {
        $this->assertSameCurrency($other, __FUNCTION__);

        return new self($this->minorUnits + $other->minorUnits, $this->currency);
    }

    public function subtract(self $other): self
    {
        $this->assertSameCurrency($other, __FUNCTION__);

        return new self($this->minorUnits - $other->minorUnits, $this->currency);
    }

    public function negate(): self
    {
        return new self(-$this->minorUnits, $this->currency);
    }

    /**
     * Deterministically snap onto a price lattice — by default the LUMEX
     * nearest-10-AMD rule. Modes: nearest (half up), up, down. Exact integer
     * arithmetic; sign-symmetric so adjustments behave like prices (§05).
     */
    public function onLattice(string $mode = 'nearest', int $stepMinor = self::PRICE_LATTICE_MINOR): self
    {
        if ($stepMinor < 1) {
            throw new InvalidArgumentException('Lattice step must be a positive integer of minor units.');
        }

        $sign = $this->minorUnits < 0 ? -1 : 1;
        $abs = abs($this->minorUnits);
        $units = intdiv($abs, $stepMinor);
        $remainder = $abs % $stepMinor;

        $units = match ($mode) {
            'down' => $units,
            'up' => $remainder === 0 ? $units : $units + 1,
            default => $remainder * 2 >= $stepMinor ? $units + 1 : $units,
        };

        return new self($sign * $units * $stepMinor, $this->currency);
    }

    /** @param  array<int, self>  $values */
    public static function sum(array $values, ?Currency $currency = null): self
    {
        $total = self::zero($currency);

        foreach ($values as $money) {
            $total = $total->add($money);
        }

        return $total;
    }

    public function isZero(): bool
    {
        return $this->minorUnits === 0;
    }

    public function isNegative(): bool
    {
        return $this->minorUnits < 0;
    }

    public function compareTo(self $other): int
    {
        $this->assertSameCurrency($other, __FUNCTION__);

        return $this->minorUnits <=> $other->minorUnits;
    }

    public function equals(self $other): bool
    {
        return $this->currency === $other->currency
            && $this->minorUnits === $other->minorUnits;
    }

    public static function zero(?Currency $currency = null): self
    {
        return new self(0, $currency ?? Currency::default());
    }

    private function assertSameCurrency(self $other, string $operation): void
    {
        if ($this->currency !== $other->currency) {
            throw new InvalidArgumentException(
                "Money::{$operation} requires the same currency ({$this->currency->value} vs {$other->currency->value}).",
            );
        }
    }
}
