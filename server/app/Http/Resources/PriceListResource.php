<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\PriceList;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Price-list projection (Backend V5 §07 / §29).
 *
 * Confidential: only ever rendered behind the priceLists capability. Money is
 * exposed as AMD major through FormatsMoney so the admin editor round-trips the
 * same units the storefront shows; the authoritative *_minor columns stay on the
 * server. Type/status labels come from the enum for the en/ru/hy parity (§40).
 *
 * @mixin PriceList
 */
final class PriceListResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceList $list */
        $list = $this->resource;

        return [
            'id' => (string) $list->id,
            'code' => $list->code,
            'name' => $list->name,
            'type' => $list->type?->value,
            'typeLabel' => $list->type?->label(),
            'currency' => $list->currency,
            'priority' => $list->priority,
            'active' => (bool) $list->is_active,
            'validFrom' => $list->valid_from?->toIso8601String(),
            'validTo' => $list->valid_to?->toIso8601String(),
            'notes' => $list->notes,
            'version' => (int) $list->version,
            'itemCount' => $list->relationLoaded('items')
                ? $list->items->count()
                : null,
        ];
    }
}
