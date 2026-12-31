<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Payload for turning a standalone product into a variant of another product.
 *
 * `parentProductId` accepts the numeric id or the LX internal code the picker
 * displayed; the action resolves both through the same authority. A category
 * change is only honoured when the operator confirmed it explicitly after
 * reading the conversion preview.
 */
final class ConvertProductToVariantRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'parentProductId' => ['required', 'string', 'max:64'],
            'confirmCategoryChange' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'parentProductId.required' => __('catalog.errors.CONVERSION_PARENT_NOT_FOUND'),
        ];
    }
}
