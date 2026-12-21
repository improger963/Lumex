<?php

namespace App\Http\Resources;

use App\Models\AttributeDefinition;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Attribute definition projection for the storefront filter panel (§17) and the
 * admin attribute browser (§15). Carries its type, unit and (when loaded) its
 * option list so the UI can render the correct control.
 *
 * @mixin AttributeDefinition
 */
final class AttributeDefinitionResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var AttributeDefinition $a */
        $a = $this->resource;

        $payload = [
            'id' => (string) $a->id,
            'code' => $a->code,
            'type' => $a->type->value,
            'unit' => $a->unit,
            'label' => $a->localized('label'),
            'isFilterable' => $a->is_filterable,
            'isComparable' => $a->is_comparable,
            'order' => $a->sort_order,
            // Unbound definitions are optional by default; a category-scoped
            // query overrides this with the binding's own required flag.
            'isRequired' => false,
        ];

        if ($a->relationLoaded('categories') && $a->categories->isNotEmpty()) {
            $payload['isRequired'] = (bool) $a->categories->first()->pivot->is_required;
            $payload['order'] = (int) $a->categories->first()->pivot->sort_order;
        }

        if ($a->relationLoaded('options')) {
            $payload['options'] = AttributeOptionResource::collection($a->options)->resolve($request);
        }

        return $payload;
    }
}
