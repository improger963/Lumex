<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public catalog query parameters (V3 §14 / §16 / §17 / §18): pagination,
 * filtering, sorting, localized search. Only whitelisted sorts are honored so
 * no unimplemented ordering is exposed as functionality (§18).
 */
final class CatalogQueryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'q' => ['nullable', 'string', 'max:190'],
            'categoryId' => ['nullable', 'integer'],
            'brandId' => ['nullable', 'array', 'max:50'],
            'brandId.*' => ['integer'],
            'minPrice' => ['nullable', 'numeric', 'min:0'],
            'maxPrice' => ['nullable', 'numeric', 'min:0'],
            'featured' => ['nullable', 'boolean'],
            'attributes' => ['nullable', 'array'],                    // { code: value|value[] }
            'sort' => ['nullable', 'string', 'in:relevance,price_asc,price_desc,newest,featured'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }

    /** Normalized filter map for CatalogQueryService. @return array<string, mixed> */
    public function filters(): array
    {
        return $this->only(['q', 'categoryId', 'brandId', 'minPrice', 'maxPrice', 'featured', 'attributes', 'sort']);
    }
}
