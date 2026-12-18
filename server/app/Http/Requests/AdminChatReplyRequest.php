<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A manager's answer in a support thread (V9 §3).
 *
 * authorize() duplicates the route's `can.permission:chats` on purpose: every other
 * admin surface in this app does the same, so a route that is ever moved out from
 * under the middleware group cannot quietly start accepting a customer reply as an
 * admin one.
 *
 * An empty reply is not rejected here: ChatEngine answers EMPTY_MESSAGE, which is
 * the code the widget's error path already knows.
 */
final class AdminChatReplyRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('chats') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // Generous ceiling: the engine trims and applies the configured
            // max_message_length so the customer-facing message stays in one place.
            'text' => ['present', 'nullable', 'string', 'max:8000'],
        ];
    }
}
