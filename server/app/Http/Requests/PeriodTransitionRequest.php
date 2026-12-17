<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Period lifecycle transition (close / reopen) with an audited reason (Backend V8
 * §34 / §61). Closing is a soft review flag then a hard close; reopening is an
 * explicitly authorized exception and is always recorded.
 */
final class PeriodTransitionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
