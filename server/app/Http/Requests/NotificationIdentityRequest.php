<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * The claim keys a bell request may carry (V9 §3).
 *
 * Both are optional: an anonymous visitor identifies its bucket with `visitorId`
 * (localStorage), while a guest who only ever typed an email at checkout claims entries
 * through `email`. Neither is a credential — NotificationCenter only ever returns rows
 * that carry that exact identity, and a signed-in session IGNORES `email` entirely so one
 * account cannot read another customer's bucket by guessing their address.
 */
final class NotificationIdentityRequest extends FormRequest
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
            'email' => ['sometimes', 'nullable', 'email:rfc', 'max:190'],
            'visitorId' => ['sometimes', 'nullable', 'string', 'max:64'],
        ];
    }

    public function emailClaim(): ?string
    {
        $email = $this->validated('email');

        return is_string($email) && trim($email) !== '' ? trim($email) : null;
    }

    public function visitorId(): ?string
    {
        $visitorId = $this->validated('visitorId');

        return is_string($visitorId) && trim($visitorId) !== '' ? trim($visitorId) : null;
    }
}
