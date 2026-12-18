<?php

namespace App\Http\Requests;

use App\Enums\NotificationEventGroup;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A customer's own channel opt-ins (V9 §3).
 *
 * All five groups are required because the preferences screen posts the whole object it
 * rendered: a partial payload would let one save silently un-mute a channel the customer
 * had switched off, since an absent group resolves to the all-on default.
 *
 * `email` and `phone` are deliberately NOT accepted here. They are taken from the account
 * (`users.email`, `users.phone`), so a request cannot point someone else's order
 * confirmations at an address the caller controls.
 */
final class NotificationPreferencesUpdateRequest extends FormRequest
{
    public function authorize(): bool
    {
        // The route is auth:sanctum + active; this is the customer's own row either way.
        return $this->user() !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $rules = [];

        foreach (NotificationEventGroup::cases() as $group) {
            $rules[$group->value] = ['required', 'array'];
            $rules[$group->value.'.email'] = ['nullable', 'boolean'];
            $rules[$group->value.'.sms'] = ['nullable', 'boolean'];
        }

        return $rules;
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        return $this->validated();
    }
}
