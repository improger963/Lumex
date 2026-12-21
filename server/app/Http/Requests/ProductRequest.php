<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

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
                'categoryId' => ['sometimes', 'nullable', 'integer', 'exists:categories,id'],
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
                'availabilityType' => ['sometimes', 'nullable', 'string', 'in:in_stock,on_order,out_of_stock,discontinued'],
                'leadTimeDays' => ['sometimes', 'nullable', 'array'],
                'leadTimeDays.min' => ['nullable', 'integer', 'min:0', 'max:365'],
                'leadTimeDays.max' => ['nullable', 'integer', 'min:0', 'max:365'],
                'handlingDays' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:60'],
                'pickupReady' => ['sometimes', 'nullable', 'boolean'],
                'attributes' => ['sometimes', 'array'],
                'expectedVersion' => ['nullable', 'integer', 'min:1'],
            ],
        );
    }

    /**
     * A supplier lead-time override is a complete range or absent. Rejecting a
     * half-filled or inverted range here keeps the stored columns consistent.
     *
     * @return list<\Closure(Validator): void>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if (! $this->has('leadTimeDays') || ! is_array($this->input('leadTimeDays'))) {
                    return;
                }
                $lead = $this->input('leadTimeDays');
                $hasMin = isset($lead['min']) && $lead['min'] !== '';
                $hasMax = isset($lead['max']) && $lead['max'] !== '';
                if ($hasMin !== $hasMax) {
                    $validator->errors()->add('leadTimeDays', __('validation.required'));

                    return;
                }
                if ($hasMin && $hasMax && (int) $lead['min'] > (int) $lead['max']) {
                    $validator->errors()->add('leadTimeDays.min', __('validation.required'));
                }
            },
        ];
    }
}
