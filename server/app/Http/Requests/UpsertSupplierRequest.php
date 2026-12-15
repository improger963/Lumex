<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a supplier (V4 §15 / §23). Contacts are replaced wholesale
 * when present, with at most one primary enforced in UpsertSupplier. Duplicate
 * name/tax_id (including soft-trashed rows) is refused there — never here, so
 * the check stays consistent with the delete guard.
 */
final class UpsertSupplierRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('suppliers') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('supplier') === null;

        return [
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:190'],
            'code' => ['sometimes', 'nullable', 'string', 'max:64'],
            'legal_name' => ['sometimes', 'nullable', 'string', 'max:190'],
            'tax_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'registration_info' => ['sometimes', 'nullable', 'string', 'max:190'],
            'country_code' => ['sometimes', 'nullable', 'string', 'size:2'],
            'address' => ['sometimes', 'nullable', 'string', 'max:500'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'email' => ['sometimes', 'nullable', 'email', 'max:190'],
            'website' => ['sometimes', 'nullable', 'url', 'max:190'],
            'payment_terms' => ['sometimes', 'nullable', 'string', 'max:190'],
            'default_currency' => ['sometimes', 'nullable', 'string', 'size:3'],
            'lead_time_days_min' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:3650'],
            'lead_time_days_max' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:3650'],
            'is_active' => ['sometimes', 'boolean'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'contacts' => ['sometimes', 'array', 'max:20'],
            'contacts.*.name' => ['required', 'string', 'max:120'],
            'contacts.*.role' => ['nullable', 'string', 'max:80'],
            'contacts.*.phone' => ['nullable', 'string', 'max:40'],
            'contacts.*.email' => ['nullable', 'email', 'max:190'],
            'contacts.*.isPrimary' => ['sometimes', 'boolean'],
            'contacts.*.note' => ['nullable', 'string', 'max:500'],
        ];
    }
}
