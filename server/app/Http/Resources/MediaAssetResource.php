<?php

namespace App\Http\Resources;

use App\Models\MediaAsset;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One media-library asset (V9 §2).
 *
 * `url` is null for a private asset, and that is the whole privacy contract: no
 * public path, no guessable location, nothing for a renderer to leak. The client
 * then resolves the bytes through `downloadUrl`, an authorized API route it must
 * fetch with its session -- which is also why the storefront aggregate never
 * contains a private asset in the first place.
 *
 * The base fields match `MediaAsset` in client/src/services/types.ts; the library
 * screen additionally needs folder, visibility, size and the optimized preview, so
 * those ride along as extras the demo-mode type simply ignores.
 *
 * @mixin MediaAsset
 */
final class MediaAssetResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var MediaAsset $asset */
        $asset = $this->resource;

        $out = [
            'id' => $asset->uuid,
            'url' => $asset->publicUrl(),
            'filename' => $asset->filename,
            'alt' => $asset->altMap(),
            'createdAt' => $asset->created_at?->toIso8601String() ?? '',
            'folder' => $asset->folder,
            'visibility' => $asset->visibility,
            'version' => $asset->version,
            'downloadUrl' => '/api/v1/admin/media/'.$asset->uuid.'/download',
        ];

        if ($asset->width !== null) {
            $out['width'] = $asset->width;
        }

        if ($asset->height !== null) {
            $out['height'] = $asset->height;
        }

        if ($asset->bytes !== null) {
            $out['bytes'] = $asset->bytes;
        }

        if ($asset->mime !== null && $asset->mime !== '') {
            $out['mime'] = $asset->mime;
        }

        $preview = $asset->previewUrl();

        if ($preview !== null && $preview !== $asset->publicUrl()) {
            $out['previewUrl'] = $preview;
        }

        if ($asset->uploaded_by !== null && $asset->uploaded_by !== '') {
            $out['uploadedBy'] = $asset->uploaded_by;
        }

        return $out;
    }
}
