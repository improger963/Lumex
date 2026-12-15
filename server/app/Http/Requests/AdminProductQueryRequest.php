<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin product directory query (V3 §15). Extends the public filters with the
 * lifecycle `status` and includes drafts/archived by default (unlike the public
 * catalog, which only ever returns published rows).
 */
final class AdminProductQueryRequest extends FormRequest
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
            'q' => ['nullable', 'string', 'max:190'],
            'status' => ['nullable', 'string', 'in:draft,published,archived'],
            'categoryId' => ['nullable', 'integer'],
            'brandId' => ['nullable', 'integer'],
            'featured' => ['nullable', 'boolean'],
            'sort' => ['nullable', 'string', 'in:newest,oldest,price_asc,price_desc,updated,name'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
