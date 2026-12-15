<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Body for the parameterless lifecycle transitions (approve/submit/cancel/close/
 * order and their reason-carrying variants — V4 §23). All fields are optional:
 * `reason` is only consumed by the cancelling endpoints, `expectedVersion` by
 * the optimistic-lock guards. Legality of each transition is enforced in its own
 * Action, never here.
 */
final class TransitionRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Route-level permission middleware scopes the capability per endpoint;
        // this request only guards authentication.
        return $this->user() !== null;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'reason' => ['sometimes', 'nullable', 'string', 'max:500'],
            'expectedVersion' => ['sometimes', 'nullable', 'integer', 'min:0'],
            // Consumed only by the "mark ordered" transition (§16).
            'expectedDate' => ['sometimes', 'nullable', 'date'],
        ];
    }
}
