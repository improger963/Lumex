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
        $state = [];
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
            'status' => 'scraping',
            'source_kind' => 'tabam',
            'source_url' => (string) $input['category_url'],
            'source_state' => $state + ['cursor' => 0, 'processed' => []],
            'disk' => 'private',
            'initiated_by' => $actor->id,
        ]);

        FetchTabAmCategory::dispatch((int) $import->id);

        return $import;
    }
}
