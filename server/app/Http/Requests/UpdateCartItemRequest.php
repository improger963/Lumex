<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Change a cart line's quantity (Backend V6 §08). Quantity zero is rejected here
 * — removal is an explicit DELETE so the two intents never collide. The engine
 * re-validates the line (publication, unit integrality, ceilings) on write.
 */
final class UpdateCartItemRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'quantity' => ['required', 'numeric', 'gt:0', 'decimal:0,3'],
        ];
    }
}
