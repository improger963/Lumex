<?php

namespace App\Services\Pricing;

/**
 * Full multi-line authoritative quote result (Backend V5 §22 — §24).
 *
 * Carries every value §22 demands — base/eligible/volume unit prices, applied
 * promotions and coupon benefits, allocation-accurate line totals, the tax
 * breakdown, currency, commercial eligibility, pricing revision and quote
 * expiration — plus the exact `snapshot` array that becomes the immutable
 * quote record (§24). The engine itself is pure: persisting a QuoteResult is
 * the QuoteService's job, never this DTO's.
 */
final class QuoteResult
{
    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  list<array{kind: string, id: int, reason: string}>  $rejected
     * @param  array{code: string|null, valid: bool, reason: string|null, discount_minor: int, benefit_type: string|null}|null  $coupon
     * @param  array{mode: string, rate: string, tax_minor: int, net_minor: int, adds_to_total: bool, configured: bool}  $tax
     */
    public function __construct(
        public readonly array $lines,
        public readonly int $subtotalMinor,
        public readonly int $discountMinor,
        public readonly int $totalMinor,
        public readonly array $tax,
        public readonly ?array $coupon,
        public readonly string $currency,
        public readonly int $pricingRevision,
        public readonly array $appliedCart,
        public readonly array $rejected,
        public readonly ?string $expiresAt = null,
    ) {}

    /** The immutable breakdown stored on price_quotes.snapshot (§24). */
    public function snapshot(): array
    {
        return [
            'lines' => $this->lines,
            'subtotal_minor' => $this->subtotalMinor,
            'discount_minor' => $this->discountMinor,
            'total_minor' => $this->totalMinor,
            'tax' => $this->tax,
            'coupon' => $this->coupon,
            'currency' => $this->currency,
            'pricing_revision' => $this->pricingRevision,
            'applied_cart' => $this->appliedCart,
            'rejected' => $this->rejected,
            'calculated_at' => gmdate('c'),
        ];
    }

    public function toArray(): array
    {
        return $this->snapshot();
    }
}
