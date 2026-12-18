<?php

namespace App\Http\Requests;

use App\Enums\ContentKind;
use App\Enums\ContentStatus;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Saves an authored CMS document (V9 §1).
 *
 * The envelope is validated here; the DOCUMENT itself is validated by
 * ContentDocumentValidator, because its shape depends on the record's kind and
 * only the loaded record knows that. Splitting it this way keeps the wire rules
 * declarative and keeps the rich-text/URL security rules in one testable place.
 */
final class SaveContentRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Authorization is per KIND, and a role name is not a capability: an
        // operator holding content.faq through a custom role must not be locked
        // out because their role is not literally called "manager". The engine
        // re-checks against the stored record; this only refuses early.
        $capability = ContentKind::capabilityForKey((string) $this->route('key'));

        return $capability !== null && ($this->user()?->canPermission($capability) ?? false);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'data' => ['required', 'array'],
            'status' => ['sometimes', 'string', 'in:'.implode(',', array_column(ContentStatus::cases(), 'value'))],
            'publishAt' => ['sometimes', 'nullable', 'date'],
            'unpublishAt' => ['sometimes', 'nullable', 'date'],
            'expectedVersion' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * `publishAt` / `unpublishAt` are presence-sensitive: omitted means "leave the
     * boundary alone", explicit null means "clear it". Validated input alone cannot
     * express that, so the raw key set is carried alongside.
     *
     * @return array<string, string|null>
     */
    public function schedule(): array
    {
        $out = [];

        foreach (['publishAt', 'unpublishAt'] as $field) {
            if ($this->has($field)) {
                $value = $this->input($field);
                $out[$field] = is_string($value) && trim($value) !== '' ? $value : null;
            }
        }

        return $out;
    }

    public function expectedVersion(): ?int
    {
        $value = $this->input('expectedVersion');

        return is_numeric($value) ? (int) $value : null;
    }
}
