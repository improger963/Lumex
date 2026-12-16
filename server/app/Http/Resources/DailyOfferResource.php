<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Storefront daily-offer card projection (Backend V5 §20 / §28).
 *
 * Wraps the array the DailyOffers read service returns (already gated on
 * publication, availability and an effective price). Windows pass through
 * verbatim — no synthetic countdown, no rollover (§20). The nested `price` is
 * the authoritative UnitPrice mirror, so the tile never recalculates. This is a
 * public-safe shape: ids and display copy only, no customer or cost data.
 *
 * @mixin array<string, mixed>
 */
final class DailyOfferResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var array<string, mixed> $offer */
        $offer = $this->resource;

        return [
            'promotionId' => (string) $offer['promotion_id'],
            'reference' => $offer['reference'],
            'sellableType' => $offer['sellable_type'],
            'sellableId' => (string) $offer['sellable_id'],
            'productId' => (string) $offer['product_id'],
            'title' => $offer['title'],
            'description' => $offer['description'],
            'mediaRef' => $offer['media_ref'],
            'startsAt' => $offer['starts_at'],
            'endsAt' => $offer['ends_at'],
            'purchasable' => (bool) $offer['purchasable'],
            'price' => $offer['price'],
        ];
    }
}
