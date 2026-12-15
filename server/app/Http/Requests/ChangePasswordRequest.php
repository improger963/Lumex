<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasPasswordRules;
use Illuminate\Foundation\Http\FormRequest;

final class ChangePasswordRequest extends FormRequest
{
    use HasPasswordRules;

    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return array_merge([
            'currentPassword' => ['required', 'string', 'min:1', 'max:4096'],
        ], $this->passwordRules('newPassword'));
    }
}
