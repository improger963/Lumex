<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One private staging row from the supplied TAB.am review dataset.
 *
 * Loaded only by the local `lumex:tabam:stage` command — never a catalog source of
 * truth and never publicly readable. `identity` is the stable per-source key
 * (canonical detail URL when verified, otherwise listing page + position), so a
 * re-sort of the dataset never skips or duplicates unseen items. `tab_code` is an
 * audit column only; rows whose TAB codes coincide are kept apart on purpose.
 * `db_check` stores the latest live duplicate cross-check, `conflict_flags` the
 * collisions/gaps detected at stage time (both recomputed on every re-stage).
 */
class TabamStagingRow extends Model
{
    protected $table = 'tabam_staging_rows';

    protected $fillable = [
        'row_index', 'identity', 'source_url', 'image_url', 'enriched_at', 'enrich_error',
        'source_page', 'position', 'batch_no',
        'tab_code', 'sku', 'name_hy', 'name_ru', 'category_name', 'brand_name',
        'category_hint_id', 'brand_hint_id', 'cost_minor', 'price_minor', 'list_minor',
        'markup_percent', 'color_hy', 'color_ru', 'parent_sku', 'description_hy',
        'description_ru', 'state', 'reason', 'conflict_flags', 'db_check',
    ];

    protected function casts(): array
    {
        return [
            'row_index' => 'integer',
            'position' => 'integer',
            'batch_no' => 'integer',
            'category_hint_id' => 'integer',
            'brand_hint_id' => 'integer',
            'cost_minor' => 'integer',
            'price_minor' => 'integer',
            'list_minor' => 'integer',
            'markup_percent' => 'integer',
            'conflict_flags' => 'array',
            'db_check' => 'array',
            'enriched_at' => 'datetime',
        ];
    }
}
