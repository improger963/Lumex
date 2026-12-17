<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Reversal request for a posted journal entry (Backend V8 §32 / §61). A reversal is
 * a NEW balanced compensating entry — the original is only flagged, never edited.
 * The optional reason is recorded on both the reversal memo and the audit trail.
 */
final class ReverseJournalEntryRequest extends FormRequest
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
        ];
    }
}
