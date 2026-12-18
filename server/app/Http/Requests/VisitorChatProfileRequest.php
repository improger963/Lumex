<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Opening (or re-saving) a support thread from the storefront widget (V9 §3).
 *
 * Thin on purpose. The rules that carry a chat-specific error code — a name shorter
 * than two characters, a contact that is not usable — belong to ChatEngine, because
 * the widget already handles INVALID_CHAT_PROFILE the way it handles every other
 * code from the mock. A validator that answered 422 VALIDATION_ERROR instead would
 * silently change what a customer sees for the same mistake.
 *
 * What is validated here is the envelope: the column widths, and a locale the
 * content tables can actually serve.
 */
final class VisitorChatProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Public endpoint: the privacy question is "which thread does this browser
        // own", and ChatEngine::resolveThread is the single place that answers it.
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'visitorId' => ['required', 'string', 'max:64'],
            // Present but nullable for the same reason as the message body: a blank
            // name is the engine's INVALID_CHAT_PROFILE, not a validator 422.
            'name' => ['present', 'nullable', 'string', 'max:160'],
            'contact' => ['present', 'nullable', 'string', 'max:200'],
            'locale' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', (array) config('lumex.locales'))],
        ];
    }

    /**
     * The exact shape ChatEngine consumes, with the keys the engine reads.
     *
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        return $this->only(['visitorId', 'name', 'contact', 'locale']);
    }
}
