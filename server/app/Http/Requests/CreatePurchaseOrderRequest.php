<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create a purchase order (V4 §16 / §23). Draft only — submit/approve/order/
 * cancel/close are separate authorized transitions. unitPrice is optional; when
 * omitted the Action falls back to the recorded supplier price and refuses
 * (PO_LINE_PRICE_REQUIRED) rather than invent one. Monetary line figures ride
 * in minor units; unitPrice is AMD major at the boundary.
 */
final class CreatePurchaseOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('purchases') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'supplierId' => ['required', 'integer', 'min:1'],
            'warehouseId' => ['required', 'integer', 'min:1'],
            'currency' => ['sometimes', 'nullable', 'string', 'size:3'],
            'orderDate' => ['sometimes', 'nullable', 'date'],
            'expectedDate' => ['sometimes', 'nullable', 'date', 'after_or_equal:orderDate'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'discountMinor' => ['sometimes', 'integer', 'min:0'],
            'taxMinor' => ['sometimes', 'integer', 'min:0'],
            'shippingMinor' => ['sometimes', 'integer', 'min:0'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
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
