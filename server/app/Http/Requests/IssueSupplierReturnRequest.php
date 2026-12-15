<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Issue a supplier return (V4 §18 / §23). Gated by the `returns` capability.
 * Lines reference accepted goods-receipt items; eligibility (accepted minus
 * already-returned) is capped in IssueSupplierReturn, which never produces a
 * refund or credit — only the inventory movement and its receipt reference.
 */
final class IssueSupplierReturnRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('returns') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'supplierId' => ['required', 'integer', 'min:1'],
            'warehouseId' => ['required', 'integer', 'min:1'],
            'goodsReceiptId' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:500'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'idempotencyKey' => ['sometimes', 'nullable', 'string', 'max:128'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.goodsReceiptItemId' => ['required', 'integer', 'min:1'],
            'lines.*.qty' => ['required', 'numeric', 'gt:0'],
            'lines.*.reason' => ['sometimes', 'nullable', 'string', 'max:500'],
        ];
    }
}
