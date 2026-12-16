<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Cancel an order (Backend V6 §26). A structured reason code is mandatory —
 * cancellations drive restocking, coupon and (future) refund reconciliation, so
 * free text alone is not acceptable. `expectedVersion` fences racing staff edits.
 */
final class CancelOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Fine-grained rights (owner vs orders permission) are decided in OrderPolicy::cancel.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'reasonCode' => ['required', 'string', 'max:64'],
            'note' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
