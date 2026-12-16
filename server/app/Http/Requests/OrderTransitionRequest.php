<?php

namespace App\Http\Requests;

use App\Enums\OrderStatus;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Explicit lifecycle transition (Backend V6 §21). Only the status dimension moves
 * here — payment/fulfillment/delivery states belong to their own surfaces (§22),
 * and the Action validates the directed transition plus the optimistic version.
 */
final class OrderTransitionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'to' => ['required', 'string', Rule::in(array_column(OrderStatus::cases(), 'value'))],
            'reason' => ['sometimes', 'nullable', 'string', 'max:500'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
