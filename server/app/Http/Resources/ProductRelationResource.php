<?php

namespace App\Http\Resources;

use App\Domain\Money;
use App\Models\ProductRelation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Product relationship projection (§13). Embeds a minimal target-product
 * summary (id, slug, name, price) so the storefront can render "compatible /
 * accessory" rails without a second request. Only `is_verified` relations are
 * labelled as technically compatible by the client.
 *
 * @mixin ProductRelation
 */
final class ProductRelationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ProductRelation $r */
        $r = $this->resource;

        $target = $r->relationLoaded('target') ? $r->target : null;

        return [
            'id' => (string) $r->id,
            'relationType' => $r->relation_type,
            'isDirectional' => $r->is_directional,
            'isVerified' => $r->is_verified,
            'priority' => $r->priority,
            'compatibilityNotes' => (array) ($r->compatibility_notes ?? []),
            'target' => $target !== null ? [
                'id' => (string) $target->id,
                'slug' => $target->slug,
                'name' => $target->localized('name'),
                'price' => (float) Money::fromMinorUnits($target->base_price_minor)->toString(),
            ] : null,
        ];
    }
}
