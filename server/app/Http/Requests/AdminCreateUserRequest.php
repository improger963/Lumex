<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasPasswordRules;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class AdminCreateUserRequest extends FormRequest
{
    use HasPasswordRules;

    public function authorize(): bool
    {
        return $this->user()?->canPermission('users') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return array_merge([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'string', 'email:rfc,strict', 'max:190'],
            'phone' => ['nullable', 'string', 'max:32'],
            'role' => ['required', 'string', Rule::in(['customer', 'manager', 'admin'])],
            'adminNote' => ['nullable', 'string', 'max:2000'],
            'locale' => ['nullable', 'string', Rule::in((array) config('lumex.locales', ['hy', 'ru']))],
        ], $this->passwordRules('password'));
    }
}
