<?php

namespace App\Http\Requests;

use App\Models\MediaAsset;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Replaces the bytes behind an existing media asset (V9 §2).
 *
 * The accepted formats follow the ASSET, not the request: a private PDF
 * certificate must be replaceable by another PDF, and demanding an image there
 * would make "image replacement" impossible for exactly the documents the
 * operator most needs to swap. Visibility itself is never read from input, so a
 * replace cannot quietly move a public image onto the private disk or back.
 */
final class MediaReplaceRequest extends FormRequest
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
        $asset = $this->route('media');
        $private = $asset instanceof MediaAsset && $asset->isPrivate();

        $file = ['required', 'file', 'max:'.$maxKb];

        if (! $private) {
            $file[] = 'image';
        }

        $file[] = 'mimes:'.($private ? 'jpg,jpeg,png,webp,avif,gif,pdf' : 'jpg,jpeg,png,webp,avif,gif');

        return ['file' => $file];
    }
}
