<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a category (V3 §05). One request class; the Action distinguishes
 * create vs update. `parentId` circular/depth checks are enforced in the Action.
 * `slug` is `sometimes|nullable` so a partial PATCH cannot silently re-derive a
 * stable identifier (BUG-001).
 */
final class CategoryRequest extends FormRequest
{
    use HasLocalizedRules;

    public function authorize(): bool
    {
        return $this->user()?->canPermission('categories') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('category') === null;

        return array_merge(
            $this->localizedRules('name', $isCreate),
            $this->localizedRules('description', false, 5000),
            $this->seoRules(),
            [
                'slug' => ['sometimes', 'nullable', 'string', 'max:180', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
                'parentId' => ['nullable', 'integer', 'exists:categories,id'],
                'image' => ['nullable', 'string', 'max:2048'],
                'order' => ['nullable', 'integer', 'min:0', 'max:100000'],
                'isActive' => ['sometimes', 'boolean'],
                'isPublished' => ['sometimes', 'boolean'],
                'expectedVersion' => ['nullable', 'integer', 'min:1'],
            ],
        );
    }
}
