<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Post a goods receipt against an approved purchase order (V4 §17). Only the
 * accepted quantities are put on the shelf; rejected quantities are recorded
 * with a reason and never stocked. Over-receipt beyond the outstanding PO
 * quantity and duplicate (idempotent) posts are refused in PostGoodsReceipt.
 */
final class PostGoodsReceiptRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('purchases') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.poItemId' => ['required', 'integer', 'min:1'],
            'lines.*.qtyReceived' => ['required', 'numeric', 'gt:0'],
            'lines.*.qtyAccepted' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'lines.*.rejectionReason' => ['nullable', 'string', 'max:500'],
            'supplierDeliveryRef' => ['sometimes', 'nullable', 'string', 'max:120'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'receivedAt' => ['sometimes', 'nullable', 'date'],
            'idempotencyKey' => ['sometimes', 'nullable', 'string', 'max:128'],
            'expectedVersion' => ['sometimes', 'integer', 'min:0'],
        ];
    }

    /** @return array<string, mixed> */
    public function payload(): array
    {
        $data = array_filter($this->validated(), fn ($v) => $v !== null);
        if (isset($data['expectedVersion'])) {
            $data['version'] = (int) $data['expectedVersion'];
            unset($data['expectedVersion']);
        }

        return $data;
    }
}
