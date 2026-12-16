<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Add a line to the live cart (Backend V6 §04/§08). Cart identity is the guest
 * cookie / bearer token or the authenticated user — never a body field (§30).
 * Quantities ride as decimal strings at most 3 dp; the engine, not this request,
 * decides integrality per unit and whether the line is purchasable at all.
 * Availability is NOT fenced here: adding beyond stock is a soft issue (§08).
 */
final class AddCartItemRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'sellableType' => ['required', 'string', 'in:product,variant'],
            'sellableId' => ['required', 'integer', 'min:1'],
            'quantity' => ['required', 'numeric', 'gt:0', 'decimal:0,3'],
        ];
    }
}
