<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public catalog query parameters (V3 §14 / §16 / §17 / §18, extended for the
 * V10 storefront): pagination, filtering, sorting, localized search. Only
 * whitelisted sorts are honored so no unimplemented ordering is exposed as
 * functionality (§18).
 *
 * `categoryIds` / `inStock` / `discounted` exist because the storefront sidebar
 * and toolbar already send them (CatalogBrowser); accepting a filter the UI
 * cannot use would be dead weight, and ignoring one the UI does send would make
 * a visible control silently do nothing.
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
            'categoryIds' => ['nullable', 'array', 'max:50'],
            'categoryIds.*' => ['integer'],
            'brandId' => ['nullable', 'array', 'max:50'],
            'brandId.*' => ['integer'],
            'minPrice' => ['nullable', 'numeric', 'min:0'],
            'maxPrice' => ['nullable', 'numeric', 'min:0'],
            'featured' => ['nullable', 'boolean'],
            'inStock' => ['nullable', 'boolean'],
            'discounted' => ['nullable', 'boolean'],
            'attributes' => ['nullable', 'array'],                    // { code: value|value[] }
            // Rendered `label::value` pairs from the storefront spec sidebar.
            'specKeys' => ['nullable', 'array', 'max:50'],
            'specKeys.*' => ['string', 'max:380'],
            // Only used by the `name` sort, which orders localized names; the
            // rest of the projection is locale-independent (§14 cache key).
            'locale' => ['nullable', 'string', 'in:hy,ru'],
            'sort' => ['nullable', 'string', 'in:relevance,price_asc,price_desc,newest,featured,name,delivery_asc'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
            // Storefront lists expand active variants into independent sellables.
            // Existing consumers retain the parent-level projection by default.
            'expanded' => ['nullable', 'boolean'],
        ];
    }

    /** Normalized filter map for CatalogQueryService. @return array<string, mixed> */
    public function filters(): array
    {
        return $this->only([
            'q', 'categoryId', 'categoryIds', 'brandId', 'minPrice', 'maxPrice',
            'featured', 'inStock', 'discounted', 'attributes', 'specKeys', 'locale', 'sort', 'expanded',
        ]);
    }
}
