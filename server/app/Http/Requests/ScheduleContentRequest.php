<?php

namespace App\Http\Requests;

use App\Enums\ContentKind;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Sets a future publication window on a content record (V9 §1).
 *
 * publishAt is required: "scheduled" without a start is meaningless, and the
 * engine refuses it. Ordering of the two boundaries is checked in ContentEngine
 * against parsed instants rather than raw strings, so a timezone-carrying value
 * compares correctly.
 */
final class ScheduleContentRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Same per-kind rule as SaveContentRequest: grants decide, not role names.
        $capability = ContentKind::capabilityForKey((string) $this->route('key'));

        return $capability !== null && ($this->user()?->canPermission($capability) ?? false);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'publishAt' => ['required', 'date'],
            'unpublishAt' => ['nullable', 'date'],
            'expectedVersion' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    public function expectedVersion(): ?int
    {
        $value = $this->input('expectedVersion');

        return is_numeric($value) ? (int) $value : null;
    }
}
