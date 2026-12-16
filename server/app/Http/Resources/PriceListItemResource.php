<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\PriceListItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One priced sellable inside a price list (Backend V5 §07 / §29).
 *
 * Carries the resolved unit price in AMD major plus the sellable pair the admin
 * editor needs to re-attach it; no stock or promotion data lives here (§10/§12
 * are separate concerns).
 *
 * @mixin PriceListItem
 */
final class PriceListItemResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceListItem $item */
        $item = $this->resource;

        return [
            'id' => (string) $item->id,
            'priceListId' => (string) $item->price_list_id,
            'type' => $item->sellable_type,
            'sellableId' => (string) $item->sellable_id,
            'productId' => $item->product_id !== null ? (string) $item->product_id : null,
            'variantId' => $item->variant_id !== null ? (string) $item->variant_id : null,
            'price' => $this->major($item->unit_price_minor),
            'currency' => $item->currency,
            'validFrom' => $item->valid_from?->toIso8601String(),
            'validTo' => $item->valid_to?->toIso8601String(),
            'note' => $item->note,
        ];
    }
}
