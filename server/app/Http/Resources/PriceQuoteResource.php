<?php

namespace App\Http\Resources;

use App\Domain\Money;
use App\Models\PriceQuote;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Persisted quote projection (Backend V5 §22 / §24 / §28).
 *
 * Identified to clients ONLY by its opaque public_id uuid — the internal
 * `reference` and `created_by` stay model-hidden. Totals render in AMD major;
 * the immutable snapshot lines carry the resolved per-line breakdown captured
 * at calculation time (§24), never re-derived. `stale` flags a quote whose
 * pricing_revision fell behind the live one so checkout (V6) can demand a fresh
 * quote instead of honouring an out-of-date price.
 *
 * @mixin PriceQuote
 */
final class PriceQuoteResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceQuote $q */
        $q = $this->resource;

        $snapshot = (array) ($q->snapshot ?? []);

        return [
            'id' => $q->public_id,
            'purpose' => $q->purpose?->value,
            'currency' => $q->currency,
            'couponCode' => $q->coupon_code,
            'subtotal' => $this->major($q->subtotal_minor),
            'discount' => $this->major($q->discount_minor),
            'tax' => $this->major($q->tax_minor),
            'total' => $this->major($q->total_minor),
            'taxMode' => $q->tax_mode,
            'taxRate' => $q->tax_rate !== null ? (string) $q->tax_rate : null,
            'lines' => array_map(
                fn (array $line): array => [
                    'sellableType' => $line['sellable_type'] ?? null,
                    'sellableId' => isset($line['sellable_id']) ? (string) $line['sellable_id'] : null,
                    'productId' => isset($line['product_id']) ? (string) $line['product_id'] : null,
                    'variantId' => isset($line['variant_id']) ? (string) $line['variant_id'] : null,
                    'sku' => $line['sku'] ?? null,
                    'quantity' => $line['quantity'] ?? null,
                    'unitBase' => $this->major($line['unit_base_minor'] ?? null),
                    'unitFinal' => $this->major($line['unit_final_minor'] ?? null),
                    'lineTotal' => $this->major($line['line_total_minor'] ?? null),
                    'priceListCode' => $line['price_list_code'] ?? null,
                    'applied' => $line['applied'] ?? [],
                ],
                (array) ($snapshot['lines'] ?? []),
            ),
            'pricingRevision' => $q->pricing_revision,
            'stale' => $q->isStale(),
            'expiresAt' => $q->expires_at?->toIso8601String(),
        ];
    }

    private function major(?int $minorUnits): ?float
    {
        return $minorUnits === null ? null : (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
