<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Add a line to the live cart (Backend V6 §04/§08). Cart identity is the guest
 * cookie / bearer token or the authenticated user — never a body field (§30).
 * The sellable is addressed EITHER by its canonical (sellableType, sellableId)
 * pair OR by its catalog SKU (variant SKU first, then product SKU — the same
 * resolution the inventory imports use), so a storefront that only knows the
 * SKU resolves to the identical line. An unknown SKU is a loud 404, never a
 * guess. Quantities ride as decimal strings at most 3 dp; the engine, not this
 * request, decides integrality per unit and whether the line is purchasable.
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
            'sku' => ['required_without:sellableId', 'nullable', 'string', 'max:100'],
            'sellableType' => ['required_without:sku', 'nullable', 'string', 'in:product,variant'],
            'sellableId' => ['required_without:sku', 'nullable', 'integer', 'min:1'],
            'quantity' => ['required', 'numeric', 'gt:0', 'decimal:0,3'],
        ];
    }
}
