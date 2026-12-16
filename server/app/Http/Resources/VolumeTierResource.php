<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\VolumePriceTier;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Volume price tier projection (Backend V5 §10 / §29).
 *
 * min/max are decimal quantity strings (bcmath-backed), never floats; exactly
 * one benefit column (percent XOR unit price) is non-null by construction, so
 * the admin editor can render the ladder without re-deriving the exclusivity.
 *
 * @mixin VolumePriceTier
 */
final class VolumeTierResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var VolumePriceTier $tier */
        $tier = $this->resource;

        return [
            'id' => (string) $tier->id,
            'priceListId' => (string) $tier->price_list_id,
            'type' => $tier->sellable_type,
            'sellableId' => (string) $tier->sellable_id,
            'productId' => $tier->product_id !== null ? (string) $tier->product_id : null,
            'variantId' => $tier->variant_id !== null ? (string) $tier->variant_id : null,
            'minQty' => $tier->min_qty,
            'maxQty' => $tier->max_qty,
            'percent' => $tier->percent,
            'unitPrice' => $this->major($tier->unit_price_minor),
            'currency' => $tier->currency,
            'customerGroup' => $tier->customer_group,
            'active' => (bool) $tier->is_active,
            'validFrom' => $tier->valid_from?->toIso8601String(),
            'validTo' => $tier->valid_to?->toIso8601String(),
            'version' => (int) $tier->version,
        ];
    }
}
