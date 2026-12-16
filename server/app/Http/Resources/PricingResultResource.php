<?php

namespace App\Http\Resources;

use App\Domain\Money;
use App\Services\Pricing\QuoteResult;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Authoritative quote/preview projection (Backend V5 §22 / §26 / §28).
 *
 * Wraps a raw QuoteResult (side-effect-free preview) so the storefront and the
 * admin previewer render identical numbers — one projection for both paths,
 * which is exactly the §26 guarantee. All money leaves the server in AMD major
 * via Money (never re-derived client-side); per-line rows keep the applied
 * promotion / tier / coupon explanation chain (§16/§23). The immutable
 * pricing_revision and the quote expiry ride along so V6 can validate staleness.
 *
 * @mixin QuoteResult
 */
final class PricingResultResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var QuoteResult $r */
        $r = $this->resource;

        return [
            'currency' => $r->currency,
            'subtotal' => $this->major($r->subtotalMinor),
            'discount' => $this->major($r->discountMinor),
            'total' => $this->major($r->totalMinor),
            'tax' => [
                'mode' => $r->tax['mode'],
                'rate' => $r->tax['rate'],
                'amount' => $this->major($r->tax['tax_minor']),
                'net' => $this->major($r->tax['net_minor']),
                'addsToTotal' => (bool) ($r->tax['adds_to_total'] ?? false),
                'configured' => (bool) ($r->tax['configured'] ?? false),
            ],
            'coupon' => $r->coupon === null ? null : [
                'code' => $r->coupon['code'],
                'valid' => (bool) $r->coupon['valid'],
                'reason' => $r->coupon['reason'],
                'discount' => $this->major($r->coupon['discount_minor']),
                'benefitType' => $r->coupon['benefit_type'],
            ],
            'lines' => array_map(
                fn (array $line): array => [
                    'sellableType' => $line['sellable_type'],
                    'sellableId' => (string) $line['sellable_id'],
                    'quantity' => $line['quantity'],
                    'unitBase' => $this->major($line['unit_base_minor']),
                    'unitFinal' => $this->major($line['unit_final_minor']),
                    'lineDiscount' => $this->major($line['line_discount_minor']),
                    'lineTotal' => $this->major($line['line_total_minor']),
                    'priceListCode' => $line['price_list_code'] ?? null,
                    'promotionId' => isset($line['promotion_id']) ? (string) $line['promotion_id'] : null,
                    'promotionReference' => $line['promotion_reference'] ?? null,
                    'tier' => $line['tier'] ?? null,
                    'applied' => $line['applied'] ?? [],
                ],
                $r->lines,
            ),
            'appliedCart' => array_map(
                fn (array $a): array => [
                    'kind' => $a['kind'],
                    'id' => isset($a['id']) ? (string) $a['id'] : null,
                    'reference' => $a['reference'] ?? null,
                    'benefitType' => $a['benefit_type'] ?? null,
                    'amount' => $this->major($a['amount_minor']),
                ],
                $r->appliedCart,
            ),
            'rejected' => array_map(
                fn (array $x): array => [
                    'kind' => $x['kind'],
                    'id' => isset($x['id']) ? (string) $x['id'] : null,
                    'reason' => $x['reason'],
                ],
                $r->rejected,
            ),
            'pricingRevision' => $r->pricingRevision,
            'expiresAt' => $r->expiresAt,
        ];
    }

    private function major(?int $minorUnits): ?float
    {
        return $minorUnits === null ? null : (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
