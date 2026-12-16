<?php

namespace App\Http\Resources;

use App\Models\TaxConfiguration;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Tax configuration projection (Backend V5 §21 / §29).
 *
 * `rate` is a decimal string (never a float) to preserve the exact VAT percent.
 * Admin-only — the storefront consumes the resolved breakdown on the quote, not
 * this raw configuration row.
 *
 * @mixin TaxConfiguration
 */
final class TaxConfigurationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var TaxConfiguration $t */
        $t = $this->resource;

        return [
            'id' => (string) $t->id,
            'name' => $t->name,
            'mode' => $t->mode?->value,
            'modeLabel' => $t->mode?->label(),
            'rate' => $t->rate !== null ? (string) $t->rate : null,
            'currency' => $t->currency,
            'region' => $t->region,
            'isDefault' => (bool) $t->is_default,
            'active' => (bool) $t->is_active,
            'effectiveFrom' => $t->effective_from?->toIso8601String(),
            'effectiveTo' => $t->effective_to?->toIso8601String(),
            'notes' => $t->notes,
            'version' => (int) $t->version,
        ];
    }
}
