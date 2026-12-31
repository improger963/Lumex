<?php

namespace App\Actions\Catalog;

use App\Jobs\FetchTabAmCategory;
use App\Models\ProductImport;
use App\Models\User;

/**
 * Kick off a TAB.am category ingestion (source ingestion).
 *
 * Mirrors {@see StartProductImport} but for a live source: it records a durable
 * ProductImport (source_kind=tabam, create-only mode) with the category URL and
 * any operator-supplied taxonomy hints, then dispatches the bounded, resumable
 * queue scan. Nothing is fetched or written to the catalog synchronously here —
 * the request only opens the job and returns the handle the UI polls.
 */
final class StartTabAmImport
{
    /**
     * @param  array{category_url: string, category_id?: int|null, brand_map?: array<string, string>}  $input
     */
    public function handle(User $actor, array $input): ProductImport
    {
        $state = ['mode' => 'category', 'cursor' => 0, 'processed' => []];
        if (! empty($input['category_id'])) {
            $state['category_id'] = (int) $input['category_id'];
        }
        if (! empty($input['brand_map'])) {
            $state['brand_map'] = $input['brand_map'];
        }

        $import = ProductImport::query()->create([
            'filename' => 'tabam:'.mb_substr((string) parse_url($input['category_url'], PHP_URL_PATH) ?: $input['category_url'], 0, 120),
            'format' => 'tabam',
            'mode' => 'create',            // create-only: TAB.am never updates existing records
            'kind' => 'products',
            'status' => 'processing',
            'source_kind' => 'tabam',
            'source_url' => (string) $input['category_url'],
            'source_state' => $state,
            'disk' => 'private',
            'initiated_by' => $actor->id,
        ]);

        FetchTabAmCategory::dispatch((int) $import->id);

        return $import;
    }

    /**
     * Single-product mode: one verified TAB.am detail URL, queued preview only.
     */
    public function handleSingle(User $actor, string $url, ?int $categoryId = null): ProductImport
    {
        $this->assertAllowedUrl($url);

        $import = ProductImport::query()->create([
            'filename' => 'tabam:single:'.mb_substr((string) parse_url($url, PHP_URL_PATH) ?: $url, -100),
            'format' => 'tabam',
            'mode' => 'create',
            'kind' => 'products',
            'status' => 'processing',
            'source_kind' => 'tabam',
            'source_url' => $url,
            'source_state' => ['mode' => 'single', 'target_url' => $url, 'cursor' => 0, 'processed' => []] + ($categoryId ? ['category_id' => $categoryId] : []),
            'disk' => 'private',
            'initiated_by' => $actor->id,
        ]);

        FetchTabAmCategory::dispatch((int) $import->id);

        return $import;
    }

    /**
     * Section/pagination discovery over the public listing HTML (guarded, bounded,
     * resumable). Results land in the private staging pages table for coverage
     * comparison — never in the catalog.
     */
    public function handleDiscovery(User $actor, string $rootUrl): ProductImport
    {
        $this->assertAllowedUrl($rootUrl);

        $import = ProductImport::query()->create([
            'filename' => 'tabam:discover:'.mb_substr((string) parse_url($rootUrl, PHP_URL_PATH) ?: $rootUrl, -100),
            'format' => 'tabam',
            'mode' => 'create',
            'kind' => 'products',
            'status' => 'processing',
            'source_kind' => 'tabam',
            'source_url' => $rootUrl,
            'source_state' => ['mode' => 'discover', 'queue' => [], 'sections_done' => [], 'pages_seen' => 0, 'cards_seen' => 0],
            'disk' => 'private',
            'initiated_by' => $actor->id,
        ]);

        FetchTabAmCategory::dispatch((int) $import->id);

        return $import;
    }

    /**
     * Early HTTPS + allowlist sanity; the fetch guard re-validates everything
     * (DNS pinning, private IPs, robots, redirects) at request time regardless.
     */
    private function assertAllowedUrl(string $url): void
    {
        $hosts = (array) config('lumex.catalog.tabam.hosts', ['tab.am', 'www.tab.am']);
        $scheme = (string) parse_url($url, PHP_URL_SCHEME);
        $host = (string) parse_url($url, PHP_URL_HOST);
        if ($scheme !== 'https' || ! in_array(mb_strtolower($host), array_map('mb_strtolower', $hosts), true)) {
            throw new \App\Exceptions\ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.TABAM_HOST_NOT_ALLOWED'));
        }
    }
}
