<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create a stock transfer (V4 §12 / §22). Draft only — the approve/dispatch/
 * receive/cancel transitions are separate authorized endpoints (§23), never a
 * generic status mutation. Same-warehouse and inactive-warehouse refusals are
 * enforced in CreateTransfer.
 */
final class CreateTransferRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'fromWarehouseId' => ['required', 'integer', 'min:1'],
            'toWarehouseId' => ['required', 'integer', 'min:1', 'different:fromWarehouseId'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.sellableType' => ['required', 'string', 'in:product,variant'],
            'lines.*.sellableId' => ['required', 'integer', 'min:1'],
            'lines.*.requestedQty' => ['required', 'numeric', 'gt:0'],
        ];
    }
}
