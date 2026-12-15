<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Edit a draft purchase order (V4 §16). Only the Draft order is mutable — the
 * editable-state guard and wholesale line replacement live in
 * UpdatePurchaseOrder. Same line shape as create.
 */
final class UpdatePurchaseOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('purchases') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'currency' => ['sometimes', 'nullable', 'string', 'size:3'],
            'orderDate' => ['sometimes', 'nullable', 'date'],
            'expectedDate' => ['sometimes', 'nullable', 'date', 'after_or_equal:orderDate'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'discountMinor' => ['sometimes', 'integer', 'min:0'],
            'taxMinor' => ['sometimes', 'integer', 'min:0'],
            'shippingMinor' => ['sometimes', 'integer', 'min:0'],
            'lines' => ['sometimes', 'array', 'min:1', 'max:500'],
            'lines.*.sellableType' => ['required', 'string', 'in:product,variant'],
            'lines.*.sellableId' => ['required', 'integer', 'min:1'],
            'lines.*.qty' => ['required', 'numeric', 'gt:0'],
            'lines.*.unitPrice' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'lines.*.discountMinor' => ['sometimes', 'integer', 'min:0'],
            'lines.*.taxRate' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
            'lines.*.supplierProductId' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }
}
