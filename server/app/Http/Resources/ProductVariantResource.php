<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\ProductVariant;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Variant projection. Matches the frontend `ProductVariant` (id, label,
 * priceDelta, skuSuffix) and adds the structured combination + verified color /
 * finish / size for the product page swatches (§11). No stock field — inventory
 * is Backend V4 (§23).
 *
 * @mixin ProductVariant
 */
final class ProductVariantResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ProductVariant $v */
        $v = $this->resource;

        $combination = (array) ($v->combination ?? []);
        $label = array_values(array_filter(array_map(
            static fn ($val) => is_scalar($val) ? (string) $val : null,
            $combination,
        )));

        return [
            'id' => (string) $v->id,
            'sku' => $v->sku,
            'label' => ['hy' => implode(' / ', $label), 'ru' => implode(' / ', $label)],
            'combination' => $combination,
            'colorHex' => $v->color_hex,
            'finish' => $v->finish,
            'size' => $v->size,
            'dimensions' => $v->dimensions,
            'priceDelta' => $v->price_delta_minor !== 0 ? $this->major($v->price_delta_minor) : 0,
            'isActive' => $v->is_active,
            'order' => $v->sort_order,
        ];
    }
}
