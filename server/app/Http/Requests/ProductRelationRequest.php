<?php

namespace App\Http\Requests;

use App\Models\ProductRelation;
use Illuminate\Foundation\Http\FormRequest;

/** Create a product relationship (V3 §13). Self-reference is refused in the Action. */
final class ProductRelationRequest extends FormRequest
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
        return [
            'targetProductId' => ['required', 'integer', 'exists:products,id'],
            'relationType' => ['required', 'string', 'in:'.implode(',', ProductRelation::TYPES)],
            'isDirectional' => ['sometimes', 'boolean'],
            'isVerified' => ['sometimes', 'boolean'],
            'isActive' => ['sometimes', 'boolean'],
            'priority' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'compatibilityNotes.hy' => ['nullable', 'string', 'max:500'],
            'compatibilityNotes.ru' => ['nullable', 'string', 'max:500'],
            'verificationSource' => ['nullable', 'string', 'max:255'],
        ];
    }
}
