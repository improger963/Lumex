<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record physical fulfillment against a placed order (Backend V6 §28). Optional
 * itemIds restricts the issue to specific lines; the Action caps every line at
 * its outstanding ordered-vs-fulfilled delta, so a repeated call can never
 * over-pick. Reservations are consumed through InventoryEngine — the only stock
 * writer (§23).
 */
final class FulfillOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'itemIds' => ['sometimes', 'nullable', 'array', 'min:1', 'max:500'],
            'itemIds.*' => ['integer', 'min:1'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
