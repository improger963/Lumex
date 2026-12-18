<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * One entry in the media library (V9 §2).
 *
 * The row is metadata only — bytes live on a Laravel disk and `path` is the
 * single source of their location, so an asset can be moved between disks
 * without rewriting the content records that reference it by id.
 *
 * `visibility` is a security boundary, not a label: a `private` asset resolves
 * NO url anywhere (see {@link publicUrl()}) and is served only through an
 * authorised download route. Everything else — product galleries, banners,
 * campaign art — is `public` because the storefront renders it unauthenticated.
 */
class MediaAsset extends Model
{
    public const VISIBILITY_PUBLIC = 'public';

    public const VISIBILITY_PRIVATE = 'private';

    public const VISIBILITIES = [self::VISIBILITY_PUBLIC, self::VISIBILITY_PRIVATE];

    /** Folders the admin picker offers; free-form values are still accepted. */
    public const FOLDERS = ['general', 'heroes', 'banners', 'products', 'pages', 'campaigns', 'documents'];

    protected $table = 'media_assets';

    protected $fillable = [
        'uuid', 'disk', 'path', 'preview_path', 'filename', 'mime',
        'bytes', 'width', 'height', 'alt', 'folder', 'visibility',
        'version', 'uploaded_by', 'uploaded_by_id',
    ];

    protected function casts(): array
    {
        return [
            'alt' => 'array',
            'bytes' => 'integer',
            'width' => 'integer',
            'height' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $asset): void {
            $asset->uuid ??= (string) Str::uuid();
        });
    }

    /**
     * The library addresses assets by uuid everywhere (content records store it as
     * `imageMediaId`), so route binding uses it and the bigint id never appears on
     * the wire -- it would leak a count of uploaded files.
     */
    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @param  Builder<self>  $query */
    public function scopePublic(Builder $query): void
    {
        $query->where('visibility', self::VISIBILITY_PUBLIC);
    }

    public function isPrivate(): bool
    {
        return $this->visibility === self::VISIBILITY_PRIVATE;
    }

    /**
     * Absolute storefront URL, or null for a private asset. Never a fallback to
     * the raw path: leaking `/storage/…` for a protected document would still be
     * a guessable URL, so privacy means "no URL exists" from the API's point of
     * view and the caller must use the download route instead.
     */
    public function publicUrl(): ?string
    {
        if ($this->isPrivate() || $this->disk !== 'public') {
            return null;
        }

        $url = Storage::disk('public')->url($this->path);

        return str_starts_with($url, 'http') ? $url : (string) url($url);
    }

    /** Preview (optimised derivative) URL, falling back to the master image. */
    public function previewUrl(): ?string
    {
        if ($this->isPrivate() || $this->disk !== 'public') {
            return null;
        }

        if ($this->preview_path === null || $this->preview_path === '') {
            return $this->publicUrl();
        }

        $url = Storage::disk('public')->url($this->preview_path);

        return str_starts_with($url, 'http') ? $url : (string) url($url);
    }

    /** Localized alt text, always both locales present (possibly empty). */
    public function altMap(): array
    {
        $alt = (array) ($this->alt ?? []);

        return [
            'hy' => (string) ($alt['hy'] ?? ''),
            'ru' => (string) ($alt['ru'] ?? ''),
        ];
    }
}
