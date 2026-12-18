<?php

namespace App\Http\Requests;

use App\Models\MediaAsset;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Uploads a media-library asset (V9 §2).
 *
 * `image` inspects the file signature, so an executable renamed to .png is
 * rejected before it reaches a disk; the MIME whitelist is applied on top of it.
 * A private asset may additionally be a PDF -- protected documents (warranty
 * certificates, invoices) are part of the same library but never leave it through
 * a public URL.
 */
final class MediaUploadRequest extends FormRequest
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
        $maxKb = (int) config('lumex.catalog.image_max_kb', 8192);
        $private = $this->input('visibility') === MediaAsset::VISIBILITY_PRIVATE;

        $file = ['required', 'file', 'max:'.$maxKb];

        if (! $private) {
            $file[] = 'image';
        }

        $file[] = 'mimes:'.($private ? 'jpg,jpeg,png,webp,avif,gif,pdf' : 'jpg,jpeg,png,webp,avif,gif');

        return [
            'file' => $file,
            'filename' => ['sometimes', 'nullable', 'string', 'max:255'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:60'],
            'visibility' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', MediaAsset::VISIBILITIES)],
            'alt' => ['sometimes', 'nullable', 'array'],
            'alt.hy' => ['nullable', 'string', 'max:255'],
            'alt.ru' => ['nullable', 'string', 'max:255'],
        ];
    }
}
