<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * TAB.am cross-run deduplication ledger row (source ingestion).
 *
 * One record per TAB product URL ever inspected, so successive batches and
 * separate runs skip items already handled without trusting the mutable catalog.
 * `state` ∈ created | match | unresolved — unresolved and skipped rows are kept
 * on purpose so a partially-approved batch re-surfaces its review tail. This is
 * an ingester read-model only; it is never a catalog source of truth and never
 * carries confidential cost/margin.
 */
class TabamSeen extends Model
{
    protected $table = 'tabam_seen';

    protected $fillable = [
        'source_url', 'source_ref', 'sku', 'tab_code', 'state', 'product_import_id',
    ];

    protected function casts(): array
    {
        return [
            'product_import_id' => 'integer',
        ];
    }

    /** @return BelongsTo<ProductImport> */
    public function import(): BelongsTo
    {
        return $this->belongsTo(ProductImport::class, 'product_import_id');
    }
}
