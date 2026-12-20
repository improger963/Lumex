<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class AdminListUsersRequest extends FormRequest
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
        $max = (int) config('lumex.pagination.max_per_page', 100);

        return [
            'q' => ['nullable', 'string', 'max:120'],
            'role' => ['nullable', 'string', 'max:64'],
            // 'blocked' is the directory's non-active grouping (suspended OR
            // archived) — the same projection UserResource publishes; the
            // controller expands it, every other value is a literal status.
            'status' => ['nullable', Rule::in(['active', 'suspended', 'archived', 'blocked'])],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.$max],
        ];
    }
}
