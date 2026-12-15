<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Replace the attribute set bound to a category (V3 §09–§10). Full-sync body:
 * each entry carries its per-category knobs (required / filterable / order).
 */
final class AttachCategoryAttributesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('categories') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'attributes' => ['required', 'array'],
            'attributes.*.attributeId' => ['required', 'integer', 'exists:attribute_definitions,id'],
            'attributes.*.isRequired' => ['sometimes', 'boolean'],
            'attributes.*.isFilterable' => ['sometimes', 'boolean'],
            'attributes.*.order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
        ];
    }
}
