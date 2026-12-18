<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\MediaReplaceRequest;
use App\Http\Requests\MediaUploadRequest;
use App\Http\Requests\UpdateMediaAltRequest;
use App\Http\Resources\MediaAssetResource;
use App\Models\MediaAsset;
use App\Models\User;
use App\Services\Content\MediaLibrary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Media library surface (V9 §2).
 *
 * Uploads are multipart, not data URLs: the storefront needs real files on a
 * Laravel disk so they survive a browser, a device and a re-login. Everything
 * that touches bytes lives in MediaLibrary; this class only shapes the HTTP
 * contract the client already speaks (`listMediaAssets`, `createMediaAsset`,
 * `updateMediaAssetAlt`, `getMediaAssetUsage`, `deleteMediaAsset`).
 *
 * A private asset has no public URL anywhere in this output, and its bytes leave
 * the application only through `download`, which is session- and capability-bound.
 */
final class MediaController extends Controller
{
    /**
     * Hard ceiling on one library response. The screen filters client-side, so the
     * list stays a bare array; past this size it would need server pagination.
     */
    private const LIST_CEILING = 1000;

    public function __construct(
        private readonly MediaLibrary $library,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = MediaAsset::query()->orderByDesc('created_at')->orderByDesc('id');

        if (($folder = $request->input('folder')) !== null && $folder !== '') {
            $query->where('folder', (string) $folder);
        }

        if (($visibility = $request->input('visibility')) !== null && $visibility !== '') {
            $query->where('visibility', (string) $visibility);
        }

        if (($q = $request->input('q')) !== null && trim((string) $q) !== '') {
            $like = '%'.str_replace(['%', '_'], ['\%', '\_'], trim((string) $q)).'%';
            $query->where(fn ($inner) => $inner
                ->where('filename', 'like', $like)
                ->orWhere('path', 'like', $like));
        }

        $assets = $query->limit(self::LIST_CEILING)->get();

        return response()->json(
            $assets->map(fn (MediaAsset $asset): array => MediaAssetResource::make($asset)->resolve($request))->all(),
        );
    }

    public function store(MediaUploadRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $asset = $this->library->upload($actor, [
            'file' => $request->file('file'),
            'filename' => $request->input('filename'),
            'folder' => $request->input('folder'),
            'visibility' => $request->input('visibility'),
            'alt' => $request->input('alt'),
        ]);

        return response()->json(MediaAssetResource::make($asset)->resolve($request), 201);
    }

    /**
     * Swaps the bytes behind an existing asset. The id survives, so content records
     * referencing it keep rendering without a rewrite.
     */
    public function replace(MediaReplaceRequest $request, MediaAsset $media): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $asset = $this->library->replace($actor, $media, $request->file('file'));

        return response()->json(MediaAssetResource::make($asset)->resolve($request));
    }

    public function update(UpdateMediaAltRequest $request, MediaAsset $media): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $asset = $this->library->updateAlt($actor, $media, $request->alt(), $request->input('folder'));

        return response()->json(MediaAssetResource::make($asset)->resolve($request));
    }

    /** Content keys referencing this asset — the "can I delete it?" answer. */
    public function usage(MediaAsset $media): JsonResponse
    {
        return response()->json($this->library->usedBy($media));
    }

    /**
     * Authorized byte access. Public assets are normally served straight from the
     * storage symlink; this exists for private documents and for clients that only
     * speak the API origin.
     */
    public function download(MediaAsset $media): StreamedResponse
    {
        $path = $this->library->localPath($media);

        return response()->streamDownload(
            static function () use ($path): void {
                readfile($path);
            },
            $media->filename,
            [
                'Content-Type' => $media->mime ?: 'application/octet-stream',
                'Content-Length' => (string) filesize($path),
                // A private document must not be retained by a shared cache.
                'Cache-Control' => $media->isPrivate() ? 'private, no-store' : 'private, max-age=300',
            ],
        );
    }

    /**
     * Safe delete: 409 MEDIA_IN_USE while a content record still references the
     * asset, 204 once it is gone. Empty body, per API_CONVENTIONS §4.
     */
    public function destroy(Request $request, MediaAsset $media): Response
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->library->delete($actor, $media);

        return response()->noContent();
    }
}
