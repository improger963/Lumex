<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record physical receipt of returned goods (Backend V7 §36). Received
 * quantities are frozen in the receipt snapshot; over-receipt beyond approved
 * quantities is rejected by the engine.
 */
final class RecordReturnReceiptRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Staff right is decided by ReturnRequestPolicy::receive.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'quantities' => ['required', 'array', 'min:1'],
            'quantities.*' => ['numeric', 'min:0'],
        ];
    }
}
