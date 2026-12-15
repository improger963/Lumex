<?php

namespace App\Http\Resources;

use App\Models\AttributeOption;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Attribute option projection for dynamic filters (§17) and variant combos
 * (§11). Localized label + machine value + optional swatch color.
 *
 * @mixin AttributeOption
 */
final class AttributeOptionResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var AttributeOption $o */
        $o = $this->resource;

        return [
            'id' => (string) $o->id,
            'value' => $o->value,
            'label' => $o->localized('label'),
            'colorHex' => $o->color_hex,
            'order' => $o->sort_order,
        ];
    }
}
