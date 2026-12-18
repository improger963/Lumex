<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A customer message from the storefront widget (V9 §3).
 *
 * The profile keys are `sometimes` rather than `required` because the widget may
 * send the very first message together with the name and contact it collected, and
 * the mock's contract for that case is CHAT_PROFILE_REQUIRED (400), not a validator
 * failure. EMPTY_MESSAGE, MESSAGE_TOO_LONG and RATE_LIMITED likewise come from
 * ChatEngine so their codes and messages match what the widget already renders.
 *
 * `text` is capped at the column width only; the length rule the customer sees is
 * the engine's, since it is the one that quotes the limit back to them.
 */
final class VisitorChatMessageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'visitorId' => ['required', 'string', 'max:64'],
            // `nullable`, not `required`: TrimStrings + ConvertEmptyStringsToNull turn
            // "   " into null before the validator runs, and the contract wants the
            // engine's EMPTY_MESSAGE for that, not a 422 it has no code for.
            'text' => ['present', 'nullable', 'string', 'max:8000'],
            'name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'contact' => ['sometimes', 'nullable', 'string', 'max:200'],
            'locale' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', (array) config('lumex.locales'))],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        return $this->only(['visitorId', 'text', 'name', 'contact', 'locale']);
    }
}
