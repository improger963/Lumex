<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Confirm cash collection (Backend V7 §08). The actually collected amount is
 * staff-entered and clamped to the outstanding attempt amount by the Action —
 * the client can never over-collect silently.
 */
final class ConfirmCashCollectionRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Staff right is decided by PaymentIntentPolicy::confirm + the route grant.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'amountMinor' => ['required', 'integer', 'min:1'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
