<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a manufacturer brand (V3 §06). `name` is a single proper noun
 * (not localized). Duplicate-manufacturer prevention runs in UpsertBrand.
 *
 * `slug` is `sometimes|nullable`, never plain `nullable`: validated() would otherwise
 * return slug=null on every partial PATCH and the action would re-derive (and
 * silently rename) a stable identifier (BUG-001).
 */
final class BrandRequest extends FormRequest
{
    use HasLocalizedRules;

    public function authorize(): bool
    {
        return $this->user()?->canPermission('brands') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('brand') === null;

        return array_merge(
            $this->localizedRules('description', false, 5000),
            $this->seoRules(),
            [
                'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'min:1', 'max:180'],
                'slug' => ['sometimes', 'nullable', 'string', 'max:180', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
                'logo' => ['nullable', 'string', 'max:2048'],
                'country' => ['nullable', 'string', 'max:90'],
                'website' => ['nullable', 'url:http,https', 'max:255'],
                'isActive' => ['sometimes', 'boolean'],
                'isPublished' => ['sometimes', 'boolean'],
                'order' => ['nullable', 'integer', 'min:0', 'max:100000'],
                'expectedVersion' => ['nullable', 'integer', 'min:1'],
            ],
        );
    }
}
