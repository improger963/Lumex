<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin product directory query (V3 §15). Extends the public filters with the
 * lifecycle `status` and includes drafts/archived by default (unlike the public
 * catalog, which only ever returns published rows).
 *
 * The stock, discount, price and catalogue-health keys exist because the admin
 * directory already sends them; every one is answered from real balances, real
 * promotion windows or real columns, so no chip is a no-op (§15).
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
            // Exact-id narrowing (audit F32): lets consumers such as the order
            // detail page fetch only the products an order references instead
            // of walking the whole admin directory.
            'ids' => ['nullable', 'array', 'max:200'],
            'ids.*' => ['integer'],
            // `all` is the directory's own "no lifecycle filter" sentinel, which the
            // controller already branches on; rejecting it here made a documented
            // query answer 422 (BUG-016 review).
            'status' => ['nullable', 'string', 'in:all,draft,published,archived'],
            'categoryId' => ['nullable', 'integer'],
            'brandId' => ['nullable', 'integer'],
            'featured' => ['nullable', 'boolean'],
            'minPrice' => ['nullable', 'numeric', 'min:0'],
            'maxPrice' => ['nullable', 'numeric', 'min:0'],
            'inStock' => ['nullable', 'boolean'],
            'discounted' => ['nullable', 'boolean'],
            'archived' => ['nullable', 'boolean'],
            // Parent-candidate mode (§2): the picker narrows the directory to records
            // that may host a family and excludes the record being edited.
            'forParent' => ['nullable', 'boolean'],
            'excludeProductId' => ['nullable', 'integer', 'min:1'],
            'stock' => ['nullable', 'string', 'in:low,out'],
            'health' => ['nullable', 'string', 'in:missingPhotos,missingPrices,profitWarnings'],
            'sort' => ['nullable', 'string', 'in:newest,oldest,price_asc,price_desc,updated,name,internalCode_asc,internalCode_desc'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
