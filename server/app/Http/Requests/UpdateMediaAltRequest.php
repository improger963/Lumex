<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Edits the localized alt text of a media asset, optionally re-filing it in the
 * library (V9 §2).
 *
 * Visibility is deliberately NOT editable: turning a public image into a private
 * document (or back) has to move bytes between disks, and silently re-pointing an
 * asset that a published page already renders would break it. The safe operation
 * is upload-with-the-right-visibility, so that choice stays with the operator.
 *
 * Alt text is the accessibility contract for an image the storefront renders, so
 * both locales are accepted independently: an untranslated hy is reported by the
 * completeness dashboard rather than silently filled from ru.
 */
final class UpdateMediaAltRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('content.media') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'alt' => ['required', 'array'],
            'alt.hy' => ['nullable', 'string', 'max:255'],
            'alt.ru' => ['nullable', 'string', 'max:255'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:60'],
        ];
    }

    /**
     * @return array{hy: string, ru: string}
     */
    public function alt(): array
    {
        $alt = (array) $this->validated('alt');

        return [
            'hy' => trim((string) ($alt['hy'] ?? '')),
            'ru' => trim((string) ($alt['ru'] ?? '')),
        ];
    }
}
