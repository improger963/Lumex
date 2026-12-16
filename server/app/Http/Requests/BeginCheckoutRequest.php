<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Open a checkout session against the caller's live cart (Backend V6 §11). The
 * cart is resolved from the auth principal or the guest cart token — the body
 * carries no cart reference, so one shopper can never drive another's cart.
 */
final class BeginCheckoutRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            // Everything else is derived server-side; only an optional contact
            // prefill may accompany the begin call (§11).
            'contact' => ['sometimes', 'array'],
            'contact.name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'contact.phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'contact.email' => ['sometimes', 'nullable', 'email', 'max:190'],
        ];
    }
}
