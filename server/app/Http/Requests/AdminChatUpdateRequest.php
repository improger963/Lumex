<?php

namespace App\Http\Requests;

use App\Enums\ChatConversationStatus;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Inbox bookkeeping: status, assignee, internal note (V9 §3).
 *
 * Every key is `sometimes`, and the presence of a key IS the instruction — an
 * omitted `internalNotes` leaves the note alone, an explicit empty string clears it.
 * That is why the controller forwards `$request->validated()` rather than a fixed
 * list of fields: validated() keeps exactly the keys the client sent.
 *
 * `assignedManagerId` is a bigint id rendered as a string, matching how every other
 * user reference crosses the wire here.
 */
final class AdminChatUpdateRequest extends FormRequest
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
            'status' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', ChatConversationStatus::values())],
            'assignedManagerId' => ['sometimes', 'nullable', 'string', 'regex:/^\d{1,20}$/'],
            'internalNotes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            // §3 order-related conversations: existence is checked by the engine,
            // which can answer with the platform's error contract.
            'orderId' => ['sometimes', 'nullable', 'string', 'regex:/^\d{1,20}$/'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function patch(): array
    {
        return $this->validated();
    }
}
