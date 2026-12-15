<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class AdminUpdateUserRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('users') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'string', 'min:2', 'max:120'],
            'email' => ['sometimes', 'string', 'email:rfc,strict', 'max:190'],
            'phone' => ['nullable', 'string', 'max:32'],
            'role' => ['sometimes', 'string', Rule::in(['customer', 'manager', 'admin'])],
            'roles' => ['sometimes', 'array', 'min:1'],
            'roles.*' => ['string', 'max:64'],
            'status' => ['sometimes', Rule::in(['active', 'suspended', 'archived'])],
            'blocked' => ['sometimes', 'boolean'],
            'adminNote' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
