<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a warehouse (V4 §14 / §22).
 *
 * name/address/notes are plain staff-entered strings (not storefront
 * translations). Code is upper-cased and de-duplicated in the Action; the
 * default flag is honoured there so exactly one warehouse stays default.
 */
final class WarehouseRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('warehouse') === null;

        return [
            'code' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:32', 'regex:/^[A-Za-z0-9._\-]+$/'],
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:120'],
            'address' => ['nullable', 'string', 'max:500'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:190'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'isActive' => ['sometimes', 'boolean'],
            'isDefault' => ['sometimes', 'boolean'],
            'expectedVersion' => ['sometimes', 'integer', 'min:0'],
        ];
    }

    /**
     * Bridge the camelCase request field to the Action's `is_default` key so
     * the wiring stays a single flat array.
     *
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $data = $this->validated();
        if (array_key_exists('isDefault', $data)) {
            $data['is_default'] = (bool) $data['isDefault'];
            unset($data['isDefault']);
        }

        return $data;
    }
}
