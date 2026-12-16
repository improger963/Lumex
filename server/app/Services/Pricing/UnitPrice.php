<?php

namespace App\Services\Pricing;

use Carbon\CarbonImmutable;

/**
 * Authoritative unit-level price for one sellable (Backend V5 §03 / §22).
 *
 * Carries the full explanation chain required by §16/§26: the selected base
 * (list or stored) price, the winning promotion, the volume tier hit, plus
 * applied/rejected rule entries — the client renders this mirror instead of
 * recomputing anything. Amounts are integer minor units; `finalMinor` is the
 * single lattice-rounded unit price (§05). `status` keeps the V1
 * PricingSummary vocabulary (active|scheduled|expired|inactive|none) so the
 * storefront needs no translation layer.
 */
final class UnitPrice
{
    /**
     * @param  list<array{kind: string, id: int|string, detail?: string}>  $applied
     * @param  list<array{kind: string, id: int|string, reason: string}>  $rejected
     */
    public function __construct(
        public readonly int $baseMinor,
        public readonly int $finalMinor,
        public readonly string $currency,
        public readonly ?int $priceListId = null,
        public readonly ?string $priceListCode = null,
        public readonly ?int $promotionId = null,
        public readonly ?string $promotionReference = null,
        public readonly string $source = 'none',
        public readonly string $status = 'active',
        public readonly ?CarbonImmutable $startsAt = null,
        public readonly ?CarbonImmutable $endsAt = null,
        public readonly ?array $tier = null,
        public readonly ?array $scheduled = null,
        public readonly array $applied = [],
        public readonly array $rejected = [],
    ) {}

    public function discountMinor(): int
    {
        return max(0, $this->baseMinor - $this->finalMinor);
    }

    public function discountPercent(): int
    {
        if ($this->baseMinor <= 0 || $this->discountMinor() === 0) {
            return 0;
        }

        return (int) round($this->discountMinor() * 100 / $this->baseMinor);
    }

    /** Shape consumed by the storefront PricingSummary contract. */
    public function toArray(): array
    {
        return [
            'baseMinor' => $this->baseMinor,
            'effectiveMinor' => $this->finalMinor,
            'discountMinor' => $this->discountMinor(),
            'discountPercent' => $this->discountPercent(),
            'source' => $this->source,
            'status' => $this->status,
            'currency' => $this->currency,
            'promotionId' => $this->promotionId === null ? null : (string) $this->promotionId,
            'priceListCode' => $this->priceListCode,
            'startsAt' => $this->startsAt?->toIso8601String(),
            'endsAt' => $this->endsAt?->toIso8601String(),
            'tier' => $this->tier,
            'scheduled' => $this->scheduled,
            'applied' => $this->applied,
            'rejected' => $this->rejected,
        ];
    }
}
