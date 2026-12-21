<?php

namespace Database\Seeders;

use App\Enums\ContentKind;
use App\Enums\ContentStatus;
use App\Models\ContentRecord;
use App\Models\MediaAsset;
use App\Support\SiteContentCache;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Storage;

/**
 * CMS default content + default media library (V9 §1, §2).
 *
 * A backend install must render a complete bilingual storefront on first boot.
 * The document set is the committed `data/content_defaults.json` plus the
 * campaign artwork it references — the authoritative hy/ru copy the storefront
 * was QA'd against. Hand-written PHP copy would be a second source of truth
 * that drifts on the first edit.
 *
 * Two rules make this safe to run repeatedly:
 *
 *   - INSERT-IF-MISSING ONLY. A record whose key already exists is left completely
 *     untouched, so re-running `db:seed` can never roll back an operator's edits.
 *     Media likewise keys on its deterministic storage path.
 *   - Default artwork becomes a REAL media-library asset, not a path into the client
 *     bundle. The seeded records therefore reference `imageMediaId` + `imageUrl`
 *     exactly like an upload would, and the operator can see, replace or delete it
 *     from the library screen.
 *
 * Any unresolved token aborts the run: planting a literal `@media:…` into a live
 * document would be a broken image on the homepage, which is worse than no seed.
 */
final class ContentDefaultsSeeder extends Seeder
{
    private const TOKEN = '/^@media:([a-z0-9\-_.]+)$/';

    public function run(): void
    {
        // Bootstrap once. Deleted pages/artwork and explicit empty records on an
        // established store are operator decisions, not missing demo fixtures.
        if (ContentRecord::query()->where('key', 'site-info')->exists()) {
            $this->command?->info('Content defaults already initialized; existing configuration preserved.');

            return;
        }
        $source = database_path('seeders/data/content_defaults.json');

        if (! is_file($source)) {
            $this->command?->warn('content_defaults.json missing — restore it from the repository');

            return;
        }

        $payload = json_decode((string) file_get_contents($source), true, 512, JSON_THROW_ON_ERROR);
        $assets = $this->installMedia((array) ($payload['media'] ?? []));
        $created = 0;
        $skipped = 0;

        foreach ((array) ($payload['records'] ?? []) as $entry) {
            $key = (string) ($entry['key'] ?? '');

            if ($key === '' || ContentRecord::query()->where('key', $key)->exists()) {
                $skipped++;

                continue;
            }

            $kind = ContentKind::tryFrom((string) ($entry['kind'] ?? ''));

            if ($kind === null) {
                throw new \RuntimeException("Seed record '{$key}' has an unknown kind");
            }

            $data = $this->resolveTokens($key, $entry['data'] ?? [], $assets);
            $slug = is_string($entry['slug'] ?? null) && $entry['slug'] !== '' ? (string) $entry['slug'] : null;

            ContentRecord::query()->create([
                'key' => $key,
                'kind' => $kind->value,
                'status' => ContentStatus::tryFrom((string) ($entry['status'] ?? '')) ?? ContentStatus::Published,
                'slug' => $slug,
                'data' => $data,
                'history' => [],
                'version' => 1,
                'updated_by' => 'system',
            ]);

            $created++;
        }

        app(SiteContentCache::class)->forgetPublic();

        $this->command?->info("Content defaults: {$created} records created, {$skipped} already present, ".count($assets).' media assets available.');
    }

    /**
     * Installs the exported artwork on the public disk.
     *
     * @param  list<array<string, mixed>>  $descriptors
     * @return array<string, array{id:string, url:?string}> keyed by media name
     */
    private function installMedia(array $descriptors): array
    {
        $disk = Storage::disk('public');
        $out = [];

        foreach ($descriptors as $descriptor) {
            $name = (string) ($descriptor['name'] ?? '');
            $file = (string) ($descriptor['file'] ?? '');

            if ($name === '' || $file === '' || ! is_file(database_path('seeders/data/media/'.$file))) {
                continue;
            }

            $folder = (string) ($descriptor['folder'] ?? 'general');
            $path = 'media/'.$folder.'/'.$file;
            $existing = MediaAsset::query()->where('path', $path)->first();

            if ($existing === null) {
                if (! $disk->exists($path)) {
                    $disk->put($path, (string) file_get_contents(database_path('seeders/data/media/'.$file)));
                }

                $size = @getimagesize($disk->path($path));

                $existing = MediaAsset::query()->create([
                    'disk' => 'public',
                    'path' => $path,
                    'filename' => $file,
                    'mime' => (string) ($descriptor['mime'] ?? 'application/octet-stream'),
                    'bytes' => $disk->exists($path) ? (int) $disk->size($path) : null,
                    'width' => is_array($size) ? (int) $size[0] : null,
                    'height' => is_array($size) ? (int) $size[1] : null,
                    'alt' => (array) ($descriptor['alt'] ?? []),
                    'folder' => $folder,
                    'visibility' => MediaAsset::VISIBILITY_PUBLIC,
                    'version' => 1,
                    'uploaded_by' => 'system',
                ]);
            }

            $out[$name] = ['id' => $existing->uuid, 'url' => $existing->publicUrl()];
        }

        return $out;
    }

    /**
     * Replaces `@media:<name>` with the asset uuid (on a `*MediaId` field) or its
     * public URL (on a `*Url` field).
     *
     * @param  array<array-key, mixed>  $node
     * @param  array<string, array{id:string, url:?string}>  $assets
     * @return array<array-key, mixed>
     */
    private function resolveTokens(string $key, mixed $node, array $assets): mixed
    {
        if (! is_array($node)) {
            return $node;
        }

        $out = [];

        foreach ($node as $field => $value) {
            if (is_array($value)) {
                $out[$field] = $this->resolveTokens($key, $value, $assets);

                continue;
            }

            if (! is_string($value) || preg_match(self::TOKEN, $value, $matches) !== 1) {
                $out[$field] = $value;

                continue;
            }

            $asset = $assets[$matches[1]] ?? null;

            if ($asset === null) {
                throw new \RuntimeException("Record '{$key}' references unseeded media '{$matches[1]}'");
            }

            $out[$field] = str_ends_with((string) $field, 'MediaId') ? $asset['id'] : $asset['url'];
        }

        return $out;
    }
}
