<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Save a new address to the customer book (Backend V6 §10). Armenia-first:
 * country defaults to AM, region/city are the structured truth and the single-line
 * rendering is derived server-side when omitted. Ownership comes from the auth
 * principal only (§36) — the payload can never name a user.
 */
final class StoreAddressRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'label' => ['sometimes', 'nullable', 'string', 'max:80'],
            'recipientName' => ['required', 'string', 'max:160'],
            'phone' => ['required', 'string', 'max:40'],
            'country' => ['sometimes', 'string', 'size:2'],
            'region' => ['required', 'string', 'max:120'],
            'city' => ['required', 'string', 'max:120'],
            'street' => ['sometimes', 'nullable', 'string', 'max:200'],
            'building' => ['sometimes', 'nullable', 'string', 'max:40'],
            'apartment' => ['sometimes', 'nullable', 'string', 'max:40'],
            'postalCode' => ['sometimes', 'nullable', 'string', 'max:16'],
            'addressLine' => ['sometimes', 'nullable', 'string', 'max:300'],
            'deliveryInstructions' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'isDefault' => ['sometimes', 'boolean'],
        ];
    }

    /** @return array<string, mixed> snake_case input for AddressActions (§10). */
    public function passesData(): array
    {
        $out = [];

        foreach ([
            'label' => 'label',
            'recipientName' => 'recipient_name',
            'phone' => 'phone',
            'country' => 'country',
            'region' => 'region',
            'city' => 'city',
            'street' => 'street',
            'building' => 'building',
            'apartment' => 'apartment',
            'postalCode' => 'postal_code',
            'addressLine' => 'address_line',
            'deliveryInstructions' => 'delivery_instructions',
            'isDefault' => 'is_default',
        ] as $from => $to) {
            if ($this->has($from)) {
                $out[$to] = $this->input($from);
            }
        }

        return $out;
    }
}
