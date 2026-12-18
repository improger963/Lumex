<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * The one parameter both visitor-side reads take (V9 §3): GET /chat/conversation
 * and POST /chat/read.
 *
 * `visitorId` identifies the thread's owner-in-practice; it is NOT the credential.
 * ChatEngine only answers when the browser also carries the ChatAccess binding (or
 * the session belongs to the thread), so a guessed id buys an empty thread and
 * nothing else.
 */
final class VisitorChatReadRequest extends FormRequest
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
        ];
    }

    public function visitorId(): string
    {
        return (string) $this->validated('visitorId');
    }
}
