<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Upload private payment evidence (Backend V7 §09). Upload is never payment
 * confirmation; the file lands on a private disk and its path is never echoed
 * back (§09). The Action re-checks size and MIME server-side.
 */
final class UploadPaymentEvidenceRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Ownership is decided by PaymentIntentPolicy::uploadEvidence.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'file' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:10240'],
            'reference' => ['sometimes', 'nullable', 'string', 'max:120'],
        ];
    }
}
