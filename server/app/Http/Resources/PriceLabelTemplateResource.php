<?php

namespace App\Http\Resources;

use App\Models\PriceLabelTemplate;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Price-label template projection (Visual Price Label Designer §12).
 *
 * Returns the stored design exactly as the designer needs to rehydrate a canvas:
 * millimetre geometry, canvas layout, ordered element definitions and print
 * preferences, plus the optimistic-lock `version` the client echoes back on save.
 * No price is ever present here by construction — dynamic elements carry field
 * references, and real money is resolved separately by PriceLabelDataService (§6).
 *
 * @mixin PriceLabelTemplate
 */
final class PriceLabelTemplateResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceLabelTemplate $t */
        $t = $this->resource;

        return [
            'id' => (string) $t->id,
            'name' => $t->name,
            'widthMm' => (int) $t->width_mm,
            'heightMm' => (int) $t->height_mm,
            'orientation' => $t->orientation,
            'layout' => $t->layout ?? [],
            'elements' => $t->elements ?? [],
            'printPreferences' => $t->print_preferences,
            'isDefault' => (bool) $t->is_default,
            'schemaVersion' => (int) $t->schema_version,
            'version' => (int) $t->version,
            'createdAt' => $t->created_at?->toIso8601String(),
            'updatedAt' => $t->updated_at?->toIso8601String(),
        ];
    }
}
