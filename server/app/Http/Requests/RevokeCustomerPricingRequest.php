<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Revoke a customer pricing assignment (Backend V5 §08 / §29).
 *
 * Revocation is soft — the row is retained for history — and requires a reason
 * from the Action's whitelist (REASON_INVALID otherwise). The assignment id is a
 * route parameter; nothing about the customer is taken from the body.
 */
final class RevokeCustomerPricingRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('customerPricing') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'reason' => ['required', 'string', 'max:40'],
            'note' => ['nullable', 'string', 'max:2000'],
        ];
    }

    public function reason(): string
    {
        return (string) $this->validated('reason');
    }

    public function note(): ?string
    {
        $note = $this->validated('note');

        return is_string($note) && $note !== '' ? $note : null;
    }
}
