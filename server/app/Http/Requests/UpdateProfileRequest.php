<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class UpdateProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $locales = (array) config('lumex.locales', ['hy', 'ru']);

        return [
            'name' => ['sometimes', 'string', 'min:2', 'max:120'],
            'phone' => ['nullable', 'string', 'max:32'],
            'firstName' => ['nullable', 'string', 'max:96'],
            'lastName' => ['nullable', 'string', 'max:96'],
            'preferredLanguage' => ['nullable', 'string', Rule::in($locales)],
        ];
    }
}
