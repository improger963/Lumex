<?php

namespace App\Http\Requests;

use App\Enums\Permission;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class UpsertRoleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('roles') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $known = Permission::all();

        return [
            'name' => [$this->route('id') === null ? 'required' : 'prohibited', 'string', 'max:64', Rule::unique('roles', 'name')->ignore($this->route('id'))],
            'label' => ['sometimes', 'string', 'max:128'],
            'description' => ['nullable', 'string', 'max:1000'],
            'is_active' => ['sometimes', 'boolean'],
            'permissions' => ['sometimes', 'array'],
            'permissions.*' => ['string', Rule::in($known)],
        ];
    }
}
