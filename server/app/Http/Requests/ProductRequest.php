<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a product (V3 §07–§08). One request class for both.
 *
 * `price` is the public base price in AMD (major units); the Action converts it
 * to integer luma via Money. `costPrice` is accepted ONLY when the actor holds
 * `products.costPrice` — otherwise it is dropped before validation (§07).
 * Drafts may omit optional fields; the Action refuses to publish incomplete
 * products (§07).
 *
 * `attributes` is a { code => raw value } map validated against the category's
 * attribute definitions inside the Action (§09 category-specific validation).
 */
final class ProductRequest extends FormRequest
{
    use HasLocalizedRules;

    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    protected function prepareForValidation(): void
    {
        // Strip the confidential cost field from actors not granted products.costPrice.
        if (! ($this->user()?->canPermission('products.costPrice') ?? false)) {
            $this->request->remove('costPrice');
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('product') === null;

        return array_merge(
            $this->localizedRules('name', $isCreate, 220),
            $this->localizedRules('description', false, 20000),
            $this->seoRules(),
            [
                'sku' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:90', 'regex:/^[A-Za-z0-9._\-\/]+$/'],
                'slug' => ['sometimes', 'nullable', 'string', 'max:200', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
                'manufacturerModel' => ['nullable', 'string', 'max:120'],
                'barcode' => ['nullable', 'string', 'max:64'],
                'gtin' => ['nullable', 'string', 'max:64'],
                'categoryId' => ['nullable', 'integer', 'exists:categories,id'],
                'brandId' => ['nullable', 'integer', 'exists:brands,id'],
                'unit' => ['nullable', 'string', 'max:24'],
                'package' => ['nullable', 'array'],
                'package.unitsPerPack' => ['nullable', 'integer', 'min:1'],
                'package.packUnit' => ['nullable', 'string', 'max:24'],
                'dimensions' => ['nullable', 'array'],
                'price' => [$isCreate ? 'required' : 'sometimes', 'numeric', 'min:0'],
                'costPrice' => ['nullable', 'numeric', 'min:0'],
                'isFeatured' => ['sometimes', 'boolean'],
                'order' => ['nullable', 'integer', 'min:0', 'max:1000000'],
                'status' => ['nullable', 'string', 'in:draft,published,archived'],
                'attributes' => ['sometimes', 'array'],
                'expectedVersion' => ['nullable', 'integer', 'min:1'],
            ],
        );
    }
}
