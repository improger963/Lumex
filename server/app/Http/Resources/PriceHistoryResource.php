<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\PriceHistory;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Append-only price history row (Backend V5 §25 / §29).
 *
 * Read-only projection of a base-price change: previous/new in AMD major, the
 * source taxonomy and the acting operator. Cost price is never present here —
 * history tracks selling prices only (§25), and the model blocks updates and
 * deletes so this reflects an immutable trail.
 *
 * @mixin PriceHistory
 */
final class PriceHistoryResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceHistory $h */
        $h = $this->resource;

        return [
            'id' => (string) $h->id,
            'type' => $h->sellable_type,
            'sellableId' => (string) $h->sellable_id,
            'productId' => $h->product_id !== null ? (string) $h->product_id : null,
            'variantId' => $h->variant_id !== null ? (string) $h->variant_id : null,
            'priceListId' => $h->price_list_id !== null ? (string) $h->price_list_id : null,
            'currency' => $h->currency,
            'previousPrice' => $this->major($h->previous_unit_price_minor),
            'newPrice' => $this->major($h->new_unit_price_minor),
            'source' => $h->source?->value,
            'sourceLabel' => $h->source?->label(),
            'reason' => $h->reason,
            'effectiveAt' => $h->effective_at?->toIso8601String(),
            'actorId' => $h->actor_id !== null ? (string) $h->actor_id : null,
        ];
    }
}
