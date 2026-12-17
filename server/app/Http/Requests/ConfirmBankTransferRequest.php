<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Confirm a bank transfer (Backend V7 §09). Evidence upload alone never
 * confirms payment; this records the authorized reconciliation of actually
 * received funds with the real amount and (optional) bank reference.
 */
final class ConfirmBankTransferRequest extends FormRequest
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
            'receivedMinor' => ['required', 'integer', 'min:1'],
            'reference' => ['sometimes', 'nullable', 'string', 'max:120'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
