<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Authorize or reject a return request (Backend V7 §35). Approval alone neither
 * restocks nor refunds; per-item approved quantities may fence the decision.
 */
final class AuthorizeReturnRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Staff right is decided by ReturnRequestPolicy::authorize.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'approved' => ['required', 'boolean'],
            'rejectionReasonCode' => ['sometimes', 'nullable', 'string', 'max:40'],
            'approvedQuantities' => ['sometimes', 'nullable', 'array'],
            'approvedQuantities.*' => ['numeric', 'min:0'],
        ];
    }
}
