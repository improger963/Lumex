<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a supplier→sellable purchase mapping (V4 §16). purchasePrice is
 * AMD major units (converted to minor in UpsertSupplierProduct, which also
 * enforces a single preferred supplier per sellable). Never fabricates a price:
 * an absent cost stays null.
 */
final class UpsertSupplierProductRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('suppliers') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('supplierProduct') === null;

        return [
            'supplierId' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:1'],
            'sellableType' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:product,variant'],
            'sellableId' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:1'],
            'supplierSku' => ['sometimes', 'nullable', 'string', 'max:90'],
            'supplierModel' => ['sometimes', 'nullable', 'string', 'max:120'],
            'purchasePrice' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'nullable', 'string', 'size:3'],
            'minOrderQty' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'packageQty' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'leadTimeDays' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:3650'],
            'isActive' => ['sometimes', 'boolean'],
            'isPreferred' => ['sometimes', 'boolean'],
        ];
    }
}
