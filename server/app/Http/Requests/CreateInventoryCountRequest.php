<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Open an inventory count (V4 §13). `scope` is full (snapshot every balance in
 * the warehouse) or selected (only the listed sellables). Expected quantities
 * are captured server-side; a client can never seed them.
 */
final class CreateInventoryCountRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'warehouseId' => ['required', 'integer', 'min:1'],
            'scope' => ['sometimes', 'string', 'in:full,selected'],
            'name' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'lines' => ['sometimes', 'array', 'max:500'],
            'lines.*.sellableType' => ['required', 'string', 'in:product,variant'],
            'lines.*.sellableId' => ['required', 'integer', 'min:1'],
        ];
    }
}
