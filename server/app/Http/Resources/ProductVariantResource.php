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
 * The per-variant purchase cost is acquisition data: it is projected ONLY when
 * the variant admin controller constructs the resource for an actor holding
 * `products.costPrice` (the same gate as the product cost projection) and never
 * in a public catalog response.
 *
 * @mixin ProductVariant
 */
final class ProductVariantResource extends JsonResource
{
    use FormatsMoney;

    public function __construct(mixed $resource, private readonly bool $admin = false)
    {
        parent::__construct($resource);
    }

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
        // An operator-recorded label wins over the combination-derived one; the
        // derived text stays as the fallback so legacy variants are unaffected.
        $explicit = (array) ($v->label ?? []);
        $derived = implode(' / ', $label);

        $payload = [
            'id' => (string) $v->id,
            'productId' => (string) $v->product_id,
            'sku' => $v->sku,
            'barcode' => $v->barcode,
            'label' => [
                'hy' => (string) ($explicit['hy'] ?? $derived),
                'ru' => (string) ($explicit['ru'] ?? $explicit['hy'] ?? $derived),
            ],
            'combination' => $combination,
            'colorHex' => $v->color_hex,
            'finish' => $v->finish,
            'size' => $v->size,
            'dimensions' => $v->dimensions,
            'priceDelta' => $v->price_delta_minor !== 0 ? $this->major($v->price_delta_minor) : 0,
            'isActive' => $v->is_active,
            'order' => $v->sort_order,
        ];

        if ($this->admin) {
            $payload['cost'] = $v->cost_minor === null ? null : $this->major($v->cost_minor);
            // The directory's record code for a variant row. Derived from the
            // immutable primary key inside the variant band, so it never collides
            // with a product code (ProductVariant::internalCode()). Admin-only by the
            // same rule as the product internal code and the cost projection.
            $payload['internalCode'] = $v->internalCode();
            // The variant's OWN typed specification overrides, decoded in the same shape
            // the write path accepts. Deliberately separate from the product read model's
            // `attributes`, which is the parent values merged with these overrides: an
            // editor must resend only what this variant actually refines, otherwise a
            // saved parent value would be frozen into a variant row (§3).
            if ($v->relationLoaded('attributeValues')) {
                $own = [];
                foreach ($v->attributeValues as $value) {
                    if (! $value->relationLoaded('attribute') || $value->attribute === null) {
                        continue;
                    }
                    $own[$value->attribute->code] = $value->rawValue();
                }
                $payload['ownAttributes'] = $own;
            }
            // Provenance only exists for converted records; absent otherwise so the
            // client can distinguish "never converted" from "converted from 0".
            if ($v->origin_product_id !== null) {
                $payload['originProductId'] = (string) $v->origin_product_id;
            }
        }

        return $payload;
    }
}
