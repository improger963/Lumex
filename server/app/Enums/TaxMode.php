<?php

namespace App\Enums;

/**
 * Tax modes (Backend V5 §21).
 *
 * VatInclusive is the LUMEX default and reproduces the client contract exactly:
 * displayed prices already contain VAT, the obligation is extracted with
 * total × rate / (100 + rate) — never added on top. VatExclusive is reserved
 * for markets that display net prices (checkout would add tax); Turnover keeps
 * the owner's turnover-tax obligation as reporting only — it is NOT a checkout
 * charge, exactly like finance.ts treats it; None means no tax lines at all.
 */
enum TaxMode: string
{
    case VatInclusive = 'vat_inclusive';
    case VatExclusive = 'vat_exclusive';
    case Turnover = 'turnover';
    case None = 'none';

    /** Modes where tax is already inside the displayed/quoted price. */
    public function isInclusive(): bool
    {
        return $this === self::VatInclusive;
    }

    /** Only VatExclusive adds tax on top of a quote total (§21). */
    public function addsToTotal(): bool
    {
        return $this === self::VatExclusive;
    }

    /** Client-contract alias: 'vat' | 'turnover' | 'none' display mapping. */
    public function legacyClientMode(): string
    {
        return match ($this) {
            self::VatInclusive, self::VatExclusive => 'vat',
            self::Turnover => 'turnover',
            self::None => 'none',
        };
    }

    public function label(): string
    {
        return __('pricing.tax_modes.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
