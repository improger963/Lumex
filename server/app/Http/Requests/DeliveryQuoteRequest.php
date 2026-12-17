<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Request a delivery quotation (Backend V7 §21-§24). The address is shaped for
 * zone matching only; fees, coverage and promised windows are computed by
 * DeliveryEngine — never accepted from the client (§23).
 */
final class DeliveryQuoteRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Session/order ownership is resolved in the controller.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'methodCode' => ['required', 'string', 'max:64'],
            'address' => ['sometimes', 'nullable', 'array'],
            'address.country' => ['sometimes', 'nullable', 'string', 'max:80'],
            'address.region' => ['sometimes', 'nullable', 'string', 'max:120'],
            'address.city' => ['sometimes', 'nullable', 'string', 'max:120'],
            'address.locality' => ['sometimes', 'nullable', 'string', 'max:120'],
        ];
    }
}
