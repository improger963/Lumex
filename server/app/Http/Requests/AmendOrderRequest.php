<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Post-placement amendment (Backend V6 §27). NON-COMMERCIAL only: contact and
 * shipping-address details, delivery instructions, customer note, internal note.
 * Quantity or pricing keys are refused inside AmendOrder
 * (COMMERCIAL_AMEND_REQUIRED) — those need a re-quote/re-reserve flow that V6
 * deliberately does not expose as a silent edit.
 */
final class AmendOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'contactName' => ['sometimes', 'nullable', 'string', 'max:160'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'email' => ['sometimes', 'nullable', 'email', 'max:190'],
            'country' => ['sometimes', 'nullable', 'string', 'size:2'],
            'region' => ['sometimes', 'nullable', 'string', 'max:120'],
            'city' => ['sometimes', 'nullable', 'string', 'max:120'],
            'street' => ['sometimes', 'nullable', 'string', 'max:200'],
            'building' => ['sometimes', 'nullable', 'string', 'max:40'],
            'apartment' => ['sometimes', 'nullable', 'string', 'max:40'],
            'postalCode' => ['sometimes', 'nullable', 'string', 'max:16'],
            'deliveryInstructions' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'customerNote' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'internalNote' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /** @return array<string, mixed> snake_case input for AmendOrder (§27). */
    public function passesData(): array
    {
        $out = [];

        foreach ([
            'contactName' => 'contact_name',
            'phone' => 'phone',
            'email' => 'email',
            'country' => 'country',
            'region' => 'region',
            'city' => 'city',
            'street' => 'street',
            'building' => 'building',
            'apartment' => 'apartment',
            'postalCode' => 'postal_code',
            'deliveryInstructions' => 'delivery_instructions',
            'customerNote' => 'customer_note',
            'internalNote' => 'internal_note',
        ] as $from => $to) {
            if ($this->has($from)) {
                $out[$to] = $this->input($from);
            }
        }

        return $out;
    }
}
