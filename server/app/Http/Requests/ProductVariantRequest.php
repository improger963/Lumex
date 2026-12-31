<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a product variant (V3 §11).
 *
 * A variant is a sellable-item identity, not an inventory record (§23 — stock is
 * V4). Combination axes are color / finish / size; the Action derives a stable
 * combo_key and refuses duplicate combinations on the same product. priceDelta is
 * an optional signed adjustment to the base price, expressed in AMD major units.
 *
 * The client sends the variant's absolute selling price as a delta resolved
 * against the parent's engine price, so no absolute-price field exists here and
 * the parent's own price is never written by this endpoint.
 */
final class ProductVariantRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('variant') === null;

        return [
            'sku' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:90', 'regex:/^[A-Za-z0-9._\-\/]+$/'],
            // Variant-specific scannable identity; the Action refuses collisions with
            // any other variant or product so one barcode never means two sellables.
            'barcode' => ['sometimes', 'nullable', 'string', 'max:64'],
            'label' => ['sometimes', 'nullable', 'array'],
            'label.hy' => ['nullable', 'string', 'max:160'],
            'label.ru' => ['nullable', 'string', 'max:160'],
            'combination' => ['sometimes', 'array'],
            'combination.color' => ['nullable', 'string', 'max:80'],
            'combination.finish' => ['nullable', 'string', 'max:80'],
            'combination.size' => ['nullable', 'string', 'max:80'],
            'colorHex' => ['nullable', 'string', 'regex:/^#?[0-9a-fA-F]{6}$/'],
            'finish' => ['nullable', 'string', 'max:80'],
            'size' => ['nullable', 'string', 'max:80'],
            'dimensions' => ['nullable', 'array'],
            'priceDelta' => ['nullable', 'numeric'],
            // Per-variant purchase cost (AMD major units). Acquisition data:
            // accepted for the admin surface, never projected publicly.
            'cost' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:999999999'],
            'isActive' => ['sometimes', 'boolean'],
            'order' => ['nullable', 'integer', 'min:0', 'max:1000000'],
            // Variant-specific typed specifications (§3). Keyed by attribute code; the
            // values are validated against the admin-managed definitions by the one
            // write path (AttributeValueResolver), which refuses unknown codes.
            'attributes' => ['sometimes', 'nullable', 'array'],
        ];
    }
}
