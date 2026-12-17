<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create a customer return request (Backend V7 §34). Quantities are validated
 * against fulfilled quantities and previous returns inside ReturnEngine — the
 * request only shapes the payload. Reason codes are structured (§34).
 */
final class CreateReturnRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Ownership is decided by OrderPolicy::view + ReturnEngine eligibility.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'returnType' => ['required', 'string', 'in:commercial,defective,damaged_delivery,incorrect_product,warranty'],
            'reasonCode' => ['required', 'string', 'max:40'],
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.orderItemId' => ['required', 'integer', 'min:1'],
            'items.*.requestedQty' => ['required', 'numeric', 'min:0.001'],
            'resolutionRequested' => ['sometimes', 'nullable', 'string', 'in:refund,exchange'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'contactName' => ['sometimes', 'nullable', 'string', 'max:120'],
            'contactPhone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'contactEmail' => ['sometimes', 'nullable', 'email', 'max:180'],
        ];
    }
}
