<?php

namespace App\Services\Content;

use App\Enums\AuditEvent;
use App\Events\ContentEvent;
use App\Exceptions\ApiException;
use App\Models\MediaAsset;
use App\Models\User;
use App\Support\SiteContentCache;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * The media library write path (V9 §2).
 *
 * Three rules shape it:
 *
 *   1. Bytes live on a Laravel disk; the row is metadata. Client filenames are
 *      never used -- the stored path is generated, which is what makes traversal
 *      and collision impossible (same convention as AddProductImage).
 *   2. Optimization is non-destructive. The master upload is kept verbatim and a
 *      downscaled WebP derivative is written next to it, so an operator can always
 *      recover the original. GD is used because that is what this PHP build has;
 *      no new dependency is introduced.
 *   3. Deletion is safe by construction: an asset referenced by any content record
 *      is refused with 409 MEDIA_IN_USE, and the row is removed before the bytes,
 *      never the other way round. A crash therefore leaves dead bytes on disk
 *      (harmless) rather than a row pointing at nothing (a broken storefront image).
 *
 * Privacy is enforced here, not in the view layer: a `private` asset is stored on
 * the private disk, is absent from the public aggregate and is readable only
 * through the authorized download route.
 */
final class MediaLibrary
{
    public function __construct(
        private readonly SiteContentCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input  validated upload envelope
     */
    public function upload(User $actor, array $input): MediaAsset
    {
        $file = $input['file'] ?? null;

        if (! $file instanceof UploadedFile) {
            throw new ApiException(
                statusCode: 422,
                errorCode: 'MEDIA_REQUIRED',
                message: 'A file is required',
            );
        }

        $folder = $this->folder($input['folder'] ?? null);
        $visibility = ($input['visibility'] ?? MediaAsset::VISIBILITY_PUBLIC) === MediaAsset::VISIBILITY_PRIVATE
            ? MediaAsset::VISIBILITY_PRIVATE
            : MediaAsset::VISIBILITY_PUBLIC;

        $stored = $this->store($file, $folder, $visibility);

        $asset = MediaAsset::query()->create([
            'disk' => $stored['disk'],
            'path' => $stored['path'],
            'preview_path' => $stored['preview_path'],
            'filename' => $this->displayFilename($input['filename'] ?? null, $file, $stored['ext']),
            'mime' => $stored['mime'],
            'bytes' => $stored['bytes'],
            'width' => $stored['width'],
            'height' => $stored['height'],
            'alt' => $this->altMap($input['alt'] ?? null),
            'folder' => $folder,
            'visibility' => $visibility,
            'version' => 1,
            'uploaded_by' => $actor->name,
            'uploaded_by_id' => $actor->id,
        ]);

        $this->changed($actor, $asset, AuditEvent::MediaUploaded, ['filename'], ['filename' => $asset->filename]);

        return $asset;
    }

    /**
     * Swaps the bytes behind an existing asset. The id survives, so every content
     * record referencing it keeps working without a rewrite -- which is exactly
     * why content stores mediaIds instead of URLs.
     */
    public function replace(User $actor, MediaAsset $asset, UploadedFile $file): MediaAsset
    {
        $folder = $this->folder($asset->folder);
        $previous = ['disk' => $asset->disk, 'path' => $asset->path, 'preview' => $asset->preview_path];
        $stored = $this->store($file, $folder, $asset->visibility);

        $asset->fill([
            'disk' => $stored['disk'],
            'path' => $stored['path'],
            'preview_path' => $stored['preview_path'],
            'mime' => $stored['mime'],
            'bytes' => $stored['bytes'],
            'width' => $stored['width'],
            'height' => $stored['height'],
            'version' => $asset->version + 1,
            'uploaded_by' => $actor->name,
            'uploaded_by_id' => $actor->id,
        ])->save();

        // New bytes are written first, so a failed store never destroys the
        // asset that is currently rendering.
        $this->unlink($previous['disk'], $previous['path']);
        $this->unlink($previous['disk'], $previous['preview']);

        $this->changed($actor, $asset, AuditEvent::MediaReplaced, ['path'], [
            'previousPath' => $previous['path'],
            'path' => $asset->path,
        ]);

        return $asset;
    }

    /**
     * @param  array<string, mixed>|null  $alt
     */
    public function updateAlt(User $actor, MediaAsset $asset, ?array $alt, ?string $folder = null): MediaAsset
    {
        $asset->alt = $this->altMap($alt);
        $asset->version = $asset->version + 1;

        // Re-filing moves the label only. The bytes stay put, so every URL the
        // storefront already rendered keeps working.
        if ($folder !== null) {
            $asset->folder = $this->folder($folder);
        }

        $asset->save();

        $this->changed($actor, $asset, AuditEvent::MediaAltUpdated, ['alt'], ['alt' => $asset->alt]);

        return $asset;
    }

    /**
     * Content records referencing this asset. The scan matches the serialized
     * payload rather than only `*mediaId` keys, mirroring the mock: an opaque uuid
     * appearing anywhere in a document is a reference, and a false positive merely
     * delays a delete rather than breaking a page.
     *
     * @return list<string>
     */
    public function usedBy(MediaAsset $asset): array
    {
        $needles = array_unique([$asset->uuid, $asset->path]);
        $keys = [];

        foreach (DB::table('content_records')->select(['key', 'data'])->get() as $row) {
            $haystack = (string) $row->data;

            foreach ($needles as $needle) {
                if ($needle !== '' && str_contains($haystack, $needle)) {
                    $keys[] = (string) $row->key;

                    break;
                }
            }
        }

        sort($keys);

        return array_values(array_unique($keys));
    }

    /**
     * Deletes an unreferenced asset: row first, bytes only once that commits.
     */
    public function delete(User $actor, MediaAsset $asset): void
    {
        $usage = $this->usedBy($asset);

        if ($usage !== []) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'MEDIA_IN_USE',
                message: 'Media is referenced by content',
                details: ['usedBy' => $usage],
            );
        }

        DB::transaction(function () use ($asset): void {
            $asset->delete();
        });

        $this->unlink($asset->disk, $asset->path);
        $this->unlink($asset->disk, $asset->preview_path);

        $this->cache->forgetPublic();

        event(new ContentEvent(
            audit: AuditEvent::MediaDeleted,
            entityIds: [$asset->uuid],
            actor: $actor,
            targetId: $asset->uuid,
            targetType: 'media',
            hint: ['kind' => 'media', 'filename' => $asset->filename],
            changedFields: ['deleted'],
            version: $asset->version,
            adminOnly: $asset->isPrivate(),
            auditMeta: ['path' => $asset->path],
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));
    }

    /**
     * Absolute filesystem path for an authorized stream response (private assets
     * have no public URL, so this is the only way their bytes leave the app).
     */
    public function localPath(MediaAsset $asset): string
    {
        $path = Storage::disk($asset->disk)->path($asset->path);

        if (! is_file($path)) {
            throw new ApiException(
                statusCode: 404,
                errorCode: 'MEDIA_MISSING',
                message: 'The stored file is no longer on disk',
            );
        }

        return $path;
    }

    // ------------------------------------------------------------- internals

    /**
     * @return array{disk:string, path:string, preview_path:?string, ext:string, mime:string, bytes:?int, width:?int, height:?int}
     */
    private function store(UploadedFile $file, string $folder, string $visibility): array
    {
        $ext = Str::lower((string) $file->getClientOriginalExtension()) ?: 'bin';
        $uuid = (string) Str::uuid();
        $disk = $visibility === MediaAsset::VISIBILITY_PRIVATE ? $this->diskFor(MediaAsset::VISIBILITY_PRIVATE) : $this->diskFor(MediaAsset::VISIBILITY_PUBLIC);
        $path = 'media/'.$folder.'/'.$uuid.'.'.$ext;

        $stream = fopen($file->getRealPath(), 'rb');
        Storage::disk($disk)->put($path, $stream);

        if (is_resource($stream)) {
            fclose($stream);
        }

        $width = null;
        $height = null;
        $info = @getimagesize($file->getRealPath());

        if (is_array($info)) {
            $width = $info[0] !== false ? (int) $info[0] : null;
            $height = $info[1] !== false ? (int) $info[1] : null;

            if ($width !== null && $height !== null && $width * $height > $this->maxPixels()) {
                $this->unlink($disk, $path);

                throw new ApiException(
                    statusCode: 422,
                    errorCode: 'MEDIA_TOO_LARGE',
                    message: 'Image dimensions exceed the supported pixel ceiling',
                    details: ['pixels' => $width * $height],
                );
            }
        }

        $preview = $visibility === MediaAsset::VISIBILITY_PUBLIC ? $this->optimize($disk, $path, $uuid, $folder) : null;

        return [
            'disk' => $disk,
            'path' => $path,
            'preview_path' => $preview['path'] ?? null,
            'ext' => $ext,
            'mime' => (string) ($file->getClientMimeType() ?: 'application/octet-stream'),
            'bytes' => Storage::disk($disk)->exists($path) ? (int) Storage::disk($disk)->size($path) : null,
            'width' => $width,
            'height' => $height,
        ];
    }

    /**
     * Writes a downscaled WebP derivative with GD. Any failure returns null: an
     * optimization step must never reject an upload whose master is already safe.
     *
     * @return array{path:string, width:int, height:int}|null
     */
    private function optimize(string $disk, string $path, string $uuid, string $folder): ?array
    {
        $master = Storage::disk($disk)->path($path);
        $size = @getimagesize($master);

        if (! is_array($size) || $size[0] < 1 || $size[1] < 1) {
            return null;
        }

        $width = (int) $size[0];
        $height = (int) $size[1];

        // A small image is already cheap to serve; re-encoding it only risks
        // quality loss on an artwork the operator chose deliberately.
        if ($width <= $this->previewWidth() && $height <= $this->previewWidth()) {
            return null;
        }

        $source = @imagecreatefromstring((string) file_get_contents($master));

        if ($source === false) {
            return null;
        }

        $scale = $this->previewWidth() / max($width, $height);
        $targetWidth = max(1, (int) round($width * $scale));
        $targetHeight = max(1, (int) round($height * $scale));

        $canvas = imagecreatetruecolor($targetWidth, $targetHeight);

        // Preserve transparency for PNG/WebP; a flattened black box behind a
        // cut-out logo is worse than no preview at all.
        imagealphablending($canvas, false);
        imagesavealpha($canvas, true);
        $transparent = imagecolorallocatealpha($canvas, 0, 0, 0, 127);
        imagefill($canvas, 0, 0, (int) $transparent);

        imagecopyresampled($canvas, $source, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

        $previewPath = 'media/previews/'.$folder.'/'.$uuid.'.webp';
        $absolute = Storage::disk($disk)->path($previewPath);

        // The derivative lives in its own tree, so the directory has to exist
        // before GD can write into it.
        if (! is_dir(dirname($absolute))) {
            @mkdir(dirname($absolute), 0775, true);
        }

        $encoded = imagewebp($canvas, $absolute, $this->previewQuality());

        imagedestroy($canvas);
        imagedestroy($source);

        return $encoded ? ['path' => $previewPath, 'width' => $targetWidth, 'height' => $targetHeight] : null;
    }

    private function unlink(string $disk, ?string $path): void
    {
        if ($path === null || $path === '') {
            return;
        }

        Storage::disk($disk)->delete($path);
    }

    private function folder(mixed $folder): string
    {
        $value = Str::lower(trim((string) ($folder ?: 'general')));

        if (! in_array($value, MediaAsset::FOLDERS, true)) {
            // An unknown folder is not an error -- the library is organized by the
            // operator -- but it must reduce to a single safe path segment. The
            // class filter also removes dots, so traversal cannot survive it.
            $value = (string) preg_replace('/[^a-z0-9\-_]/', '', $value);

            if ($value === '') {
                $value = 'general';
            }
        }

        return $value;
    }

    /**
     * Display name only. The stored path never uses it, so a hostile filename
     * cannot influence where bytes land.
     */
    private function displayFilename(mixed $provided, UploadedFile $file, string $ext): string
    {
        $name = trim((string) ($provided ?: $file->getClientOriginalName()));
        // Strip control characters and any path separator, then reduce to a
        // basename: the display name must never be able to describe a location.
        $name = (string) preg_replace('/[\x00-\x1F\x7F\/\\\\]/', '', $name);
        $name = trim(basename($name), '. ');

        if ($name === '') {
            $name = 'upload';
        }

        if (! str_ends_with(Str::lower($name), '.'.$ext)) {
            $name .= '.'.$ext;
        }

        return Str::limit($name, 200, '');
    }

    /**
     * @param  array<string, mixed>|null  $alt
     * @return array{hy:string, ru:string}
     */
    private function altMap(?array $alt): array
    {
        return [
            'hy' => trim((string) ($alt['hy'] ?? '')),
            'ru' => trim((string) ($alt['ru'] ?? '')),
        ];
    }

    /**
     * Media mutations ride `content.changed` because the storefront resolves media
     * URLs out of the same aggregate. A private asset is flagged adminOnly so
     * nothing about it is announced on the open channel.
     *
     * @param  list<string>  $changedFields
     * @param  array<string, mixed>  $meta
     */
    private function changed(
        User $actor,
        MediaAsset $asset,
        AuditEvent $audit,
        array $changedFields,
        array $meta,
    ): void {
        $this->cache->forgetPublic();

        event(new ContentEvent(
            audit: $audit,
            entityIds: [$asset->uuid],
            actor: $actor,
            targetId: $asset->uuid,
            targetType: 'media',
            hint: ['kind' => 'media', 'filename' => $asset->filename],
            changedFields: $changedFields,
            version: $asset->version,
            adminOnly: $asset->isPrivate(),
            auditMeta: $meta,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));
    }

    // ------------------------------------------------------------- config

    /** Memory guard for a decode: mirrors the catalog image ceiling (no second knob). */
    private function maxPixels(): int
    {
        return (int) config('lumex.catalog.image_max_pixels', 40_000_000);
    }

    /** Preview derivative width; the storefront never needs more for a card. */
    private function previewWidth(): int
    {
        return (int) config('lumex.content.media.preview_width', 1600);
    }

    private function previewQuality(): int
    {
        return (int) config('lumex.content.media.preview_quality', 82);
    }

    private function diskFor(string $visibility): string
    {
        return $visibility === MediaAsset::VISIBILITY_PRIVATE
            ? (string) config('lumex.content.media.private_disk', 'private')
            : (string) config('lumex.content.media.public_disk', 'public');
    }
}
