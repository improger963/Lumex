<?php

namespace App\Services\Pricing;

use App\Enums\TaxMode;
use App\Models\TaxConfiguration;
use App\Support\Qty;
use Carbon\CarbonImmutable;

/**
 * Configured-only tax resolution (Backend V5 §21).
 *
 * Rates are read exclusively from effective tax_configurations rows — nothing
 * is hardcoded, so no unverified rate ever reaches a checkout path. When no
 * configuration is effective the result reports mode none with
 * `configured: false`, letting callers surface the gap instead of inventing a
 * rate. VAT-inclusive extraction mirrors the client contract exactly:
 * tax = round(total × rate / (100 + rate)); turnover tax stays an
 * informational business obligation and never adds to the customer total.
 */
final class TaxResolver
{
    public function resolve(?CarbonImmutable $at = null, ?string $region = null): ?TaxConfiguration
    {
        $at ??= CarbonImmutable::now('UTC');

        $query = TaxConfiguration::query()->open($at);

        if ($region !== null) {
            $query->where(fn ($q) => $q->where('region', $region)->orWhereNull('region'));
        }

        return $query
            ->orderByDesc('is_default')
            ->orderByDesc('effective_from')
            ->orderBy('id')
            ->first();
    }

    /**
     * @return array{mode: string, rate: string, tax_minor: int, net_minor: int, adds_to_total: bool, configured: bool}
     */
    public function breakdown(int $totalMinor, ?CarbonImmutable $at = null, ?string $region = null): array
    {
        $config = $this->resolve($at, $region);

        if ($config === null) {
            return [
                'mode' => TaxMode::None->value,
                'rate' => '0',
                'tax_minor' => 0,
                'net_minor' => $totalMinor,
                'adds_to_total' => false,
                'configured' => false,
            ];
        }

        $rate = (string) $config->rate; // exact decimal string, e.g. "20.00"
        $bps = $config->rateBps();      // percent × 100, integer

        $taxMinor = match ($config->mode) {
            // VAT-inclusive extraction: total × rate / (100 + rate), half-up.
            TaxMode::VatInclusive => $this->roundDiv($totalMinor * $bps, 10_000 + $bps),
            // VAT-exclusive: tax on top of the quoted net total.
            TaxMode::VatExclusive => $this->roundDiv($totalMinor * $bps, 10_000),
            // Informational only — never a checkout charge (§21).
            TaxMode::Turnover => $this->roundDiv($totalMinor * $bps, 10_000),
            TaxMode::None => 0,
        };

        return [
            'mode' => $config->mode->value,
            'rate' => Qty::of($rate),
            'tax_minor' => $taxMinor,
            'net_minor' => $config->mode === TaxMode::VatInclusive ? $totalMinor - $taxMinor : $totalMinor,
            'adds_to_total' => $config->mode->addsToTotal(),
            'configured' => true,
        ];
    }

    /** Exact integer division with half-up rounding. */
    private function roundDiv(int $numerator, int $denominator): int
    {
        if ($denominator <= 0) {
            return 0;
        }

        $quotient = intdiv($numerator, $denominator);
        $remainder = $numerator % $denominator;

        return $quotient + (abs($remainder) * 2 >= $denominator ? ($numerator <=> 0) : 0);
    }
}
