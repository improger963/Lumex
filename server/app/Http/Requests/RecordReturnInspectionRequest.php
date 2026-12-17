<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record return inspection results (Backend V7 §36). Per-item condition,
 * packaging and damage outcomes feed dispositions — never restocking by
 * themselves (§37).
 */
final class RecordReturnInspectionRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Staff right is decided by ReturnRequestPolicy::inspect.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.returnItemId' => ['required', 'integer', 'min:1'],
            'items.*.condition' => ['required', 'string', 'max:40'],
            'items.*.result' => ['required', 'string', 'in:resellable,repairable,write_off'],
            'items.*.notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'overallNotes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ];
    }
}
