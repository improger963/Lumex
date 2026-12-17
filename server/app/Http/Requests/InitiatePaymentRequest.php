<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Initiate a payment for an order (Backend V7 §08/§12). Only the method code is
 * ever accepted from the client — the amount comes from the immutable order
 * snapshot inside PaymentEngine (§05). Engine eligibility re-validates the code.
 */
final class InitiatePaymentRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Ownership is decided by OrderPolicy::view in the controller.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'methodCode' => ['required', 'string', 'max:64'],
        ];
    }
}
