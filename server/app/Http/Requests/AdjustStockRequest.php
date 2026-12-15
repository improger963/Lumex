<?php

namespace App\Http\Requests;

use App\Enums\AdjustmentReason;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Adjust stock (V4 §11 / §22).
 *
 * quantity is signed: positive adds, negative subtracts. Cost edits
 * are server-gated by products.costPrice (checked in the Action).
 */
final class AdjustStockRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'warehouseId' => ['required', 'integer', 'min:1'],
            'sellableType' => ['required', 'string', 'in:product,variant'],
            'sellableId' => ['required', 'integer', 'min:1'],
            'reason' => ['required', 'string', Rule::in(array_column(AdjustmentReason::cases(), 'value'))],
            'quantity' => ['required', 'numeric', 'not_in:0'],
            'note' => ['nullable', 'string', 'max:500'],
            'documentPath' => ['nullable', 'string', 'max:255'],
            'unitCost' => ['nullable', 'integer', 'min:0'],
            'currency' => ['nullable', 'string', 'size:3'],
            'idempotencyKey' => ['nullable', 'string', 'max:128'],
        ];
    }
}
