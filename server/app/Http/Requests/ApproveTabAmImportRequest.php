<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Approval payload for selected TAB.am preview rows (source ingestion).
 *
 * Create-only: the operator sends the rows they accept plus any inline edits
 * (names, descriptions, category/brand mapping, confirmed parent, colour, price).
 * These are NOT trusted as final — {@see \App\Actions\Catalog\ApproveTabAmImport}
 * revalidates every figure and mapping at apply time. A missing brand/category or
 * an unconfirmed parent must be resolved here or the row is refused, never
 * written null.
 */
final class ApproveTabAmImportRequest extends FormRequest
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
            'rows' => ['required', 'array', 'min:1', 'max:'.config('lumex.catalog.tabam.batch_size', 10) * 4],
            'rows.*.rowId' => ['required', 'integer'],
            'rows.*.sku' => ['nullable', 'string', 'max:90'],
            'rows.*.nameHy' => ['nullable', 'string', 'max:300'],
            'rows.*.nameRu' => ['nullable', 'string', 'max:300'],
            'rows.*.descriptionHy' => ['nullable', 'string', 'max:8000'],
            'rows.*.descriptionRu' => ['nullable', 'string', 'max:8000'],
            'rows.*.categoryId' => ['nullable', 'integer', 'exists:categories,id'],
            'rows.*.brandId' => ['nullable', 'integer', 'exists:brands,id'],
            'rows.*.cost' => ['nullable', 'numeric', 'min:0'],
            'rows.*.price' => ['nullable', 'numeric', 'min:0'],
            'rows.*.colorHy' => ['nullable', 'string', 'max:80'],
            'rows.*.parentImportRowId' => ['nullable', 'integer'],
            'rows.*.parentProductId' => ['nullable', 'integer', 'exists:products,id'],
            'rows.*.confirmActiveParent' => ['nullable', 'boolean'],
            'rows.*.images' => ['nullable', 'array'],
            'rows.*.images.*' => ['nullable', 'string', 'url'],
        ];
    }
}
