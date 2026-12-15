<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasPasswordRules;
use Illuminate\Foundation\Http\FormRequest;

final class RegisterRequest extends FormRequest
{
    use HasPasswordRules;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * Whitelist on purpose: `role`, `roles`, `status`, `is_admin` are
     * silently dropped, satisfying §04 "Never accept privileged roles from
     * public registration requests".
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return array_merge([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'string', 'email:rfc,strict', 'max:190'],
            'phone' => ['nullable', 'string', 'max:32'],
        ], $this->passwordRules('password'));
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'email.email' => __('auth.validation.email'),
            'name.min' => __('auth.validation.name_min'),
        ];
    }
}
