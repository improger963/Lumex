<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Update checkout selections (Backend V6 §11-§13). Delivery and payment methods
 * are opaque codes; CheckoutEngine re-validates each against the configured
 * catalogue — an unconfigured or online-provider method is refused server-side,
 * never merely here. customerAddressId must belong to the authenticated owner
 * (§10); guests supply an inline address at placement instead.
 */
final class UpdateCheckoutRequest extends FormRequest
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
            'contactPhone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'contactEmail' => ['sometimes', 'nullable', 'email', 'max:190'],
            'deliveryMethod' => ['sometimes', 'nullable', 'string', 'max:40'],
            // BUG-013 — the zone selection so the quote can apply the zone tariff.
            'deliveryRegion' => ['sometimes', 'nullable', 'string', 'max:120'],
            'paymentMethod' => ['sometimes', 'nullable', 'string', 'max:40'],
            'customerAddressId' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'deliveryMethod' => 'delivery method',
            'paymentMethod' => 'payment method',
        ];
    }

    /**
     * camelCase at the boundary, snake_case for the engine (§11). Contact fields
     * only ride along when actually present AND non-null (the engine assigns
     * whatever it receives); selections may be explicitly cleared with null.
     *
     * @return array<string, mixed>
     */
    public function passesData(): array
    {
        $out = [];

        foreach ([
            'contactName' => 'contact_name',
            'contactPhone' => 'contact_phone',
            'contactEmail' => 'contact_email',
        ] as $from => $to) {
            if ($this->has($from) && $this->input($from) !== null) {
                $out[$to] = $this->input($from);
            }
        }

        foreach ([
            'deliveryMethod' => 'delivery_method',
            'deliveryRegion' => 'delivery_region',
            'paymentMethod' => 'payment_method',
            'customerAddressId' => 'customer_address_id',
        ] as $from => $to) {
            if ($this->has($from)) {
                $out[$to] = $this->input($from);
            }
        }

        return $out;
    }
}
