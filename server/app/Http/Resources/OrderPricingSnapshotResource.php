<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\OrderPricingSnapshot;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Frozen commercial decision record (Backend V6 §19). WHICH price list,
 * promotion, coupon, customer group and pricing revision produced the charged
 * totals — retained forever so any later dispute is reconstructable. Admin-only
 * projection: the full line snapshot and reference blobs are internal commercial
 * evidence and never leave the staff channel (§29/§36).
 *
 * @mixin OrderPricingSnapshot
 */
final class OrderPricingSnapshotResource extends JsonResource
{
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var OrderPricingSnapshot $s */
        $s = $this->resource;

        return [
            'pricingRevision' => $s->pricing_revision,
            'customerGroup' => $s->customer_group,
            'priceListRefs' => $s->price_list_refs,
            'promotionRefs' => $s->promotion_refs,
            'couponRefs' => $s->coupon_refs,
            'subtotal' => $this->major((int) $s->subtotal_minor),
            'discount' => $this->major((int) $s->discount_minor),
            'tax' => $this->major((int) $s->tax_minor),
            'taxBreakdown' => $s->tax_breakdown,
            'deliveryFee' => $this->major((int) $s->delivery_fee_minor),
            'rounding' => $this->major((int) $s->rounding_minor),
            'total' => $this->major((int) $s->total_minor),
            'currency' => $s->currency,
            'linesSnapshot' => $s->lines_snapshot,
            'calculatedAt' => $s->calculated_at?->toIso8601String(),
        ];
    }
}
