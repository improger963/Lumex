<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasPasswordRules;
use Illuminate\Foundation\Http\FormRequest;

final class ResetPasswordRequest extends FormRequest
{
    use HasPasswordRules;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return array_merge([
            'token' => ['required', 'string', 'size:48'],
        ], $this->passwordRules('password'));
    }
}
