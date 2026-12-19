<?php

namespace App\Http\Resources;

use App\Models\BackInStockSubscription;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Back-in-stock registration projection.
 *
 * Mirrors BackInStockSubscription in client/src/services/types.ts. The admin list
 * renders the product's localized name and SKU next to the contact, so both are read
 * from the eager-loaded product instead of being denormalised onto this row — the
 * name a queue shows must be the catalogue's current name.
 *
 * `notified` is the boolean the UI expects; `notified_at` remains the evidence of
 * when the shopper was actually told (null means nothing was ever sent, §6).
 *
 * @mixin BackInStockSubscription
 */
class BackInStockSubscriptionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var BackInStockSubscription $row */
        $row = $this->resource;
        $product = $row->relationLoaded('product') ? $row->product : null;

        return [
            'id' => (string) $row->id,
            'productId' => (string) $row->product_id,
            'sku' => (string) ($product?->sku ?? ''),
            'productName' => $product?->localized('name') ?? ['hy' => '', 'ru' => ''],
            'email' => $row->email,
            'phone' => $row->phone,
            'userId' => $row->user_id !== null ? (string) $row->user_id : null,
            'notified' => $row->notified_at !== null,
            'fulfilledAt' => $row->notified_at?->toIso8601String(),
            'createdAt' => $row->created_at?->toIso8601String(),
        ];
    }
}
