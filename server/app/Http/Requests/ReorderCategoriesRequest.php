<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Whole-tree reorder within a single parent (V3 §05, matches
 * client/src/services/http/categories.ts reorderCategories contract).
 */
final class ReorderCategoriesRequest extends FormRequest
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
            'parentId' => ['nullable', 'integer', 'exists:categories,id'],
            'orderedIds' => ['required', 'array', 'min:1'],
            'orderedIds.*' => ['integer', 'distinct'],
        ];
    }
}
