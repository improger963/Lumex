<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record return dispositions (Backend V7 §36/§37). Only resellable quantities
 * are eligible for restocking through InventoryEngine — executed by the caller,
 * never here. Disposition types mirror the schema contract (§36).
 */
final class RecordReturnDispositionsRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Staff right is decided by ReturnRequestPolicy::decide.
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'dispositions' => ['required', 'array', 'min:1', 'max:100'],
            'dispositions.*.returnItemId' => ['required', 'integer', 'min:1'],
            'dispositions.*.dispositionType' => ['required', 'string', 'in:resellable,damaged,defective,quarantine,supplier_return,disposal'],
            'dispositions.*.quantity' => ['required', 'numeric', 'min:0.001'],
            'dispositions.*.notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
