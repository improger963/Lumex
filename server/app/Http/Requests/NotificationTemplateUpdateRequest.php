<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin edit of one notification template (V9 §3).
 *
 * The three copy fields are required as objects because the mock's
 * `adminUpdateNotificationTemplate` replaces all six strings in one save — a partial
 * payload there means "the other side is now empty", and accepting a sparse body here
 * would let a client bug silently delete a translation.
 *
 * Lengths match what the renderers produce: 255 characters is what
 * `OutboxMessageResource` can store as a subject, and an SMS is capped near the
 * provider's own limit so an admin cannot save copy that will be rejected later.
 */
final class NotificationTemplateUpdateRequest extends FormRequest
{
    public function authorize(): bool
    {
        // `can.permission:settings` on the route decides, as on every admin group here:
        // only an admin holds that grant, and the renderer's FORBIDDEN shape is what the
        // editor already handles.
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'emailSubject' => ['required', 'array:hy,ru'],
            'emailSubject.hy' => ['nullable', 'string', 'max:255'],
            'emailSubject.ru' => ['nullable', 'string', 'max:255'],
            'emailBody' => ['required', 'array:hy,ru'],
            'emailBody.hy' => ['nullable', 'string', 'max:8000'],
            'emailBody.ru' => ['nullable', 'string', 'max:8000'],
            'smsBody' => ['required', 'array:hy,ru'],
            'smsBody.hy' => ['nullable', 'string', 'max:480'],
            'smsBody.ru' => ['nullable', 'string', 'max:480'],
            'expectedVersion' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array{emailSubject: array{hy?: string|null, ru?: string|null}, emailBody: array{hy?: string|null, ru?: string|null}, smsBody: array{hy?: string|null, ru?: string|null}, expectedVersion?: int|null}
     */
    public function payload(): array
    {
        $payload = [];

        foreach (['emailSubject', 'emailBody', 'smsBody'] as $field) {
            /** @var array{hy?: string|null, ru?: string|null} $pair */
            $pair = (array) $this->validated($field);
            $payload[$field] = $pair;
        }

        $expected = $this->input('expectedVersion');
        $payload['expectedVersion'] = is_numeric($expected) ? (int) $expected : null;

        return $payload;
    }
}
