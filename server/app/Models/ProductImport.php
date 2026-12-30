<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Import job record (V3 §19, extended for inventory in V4 §27).
 *
 * kind ∈ products | inventory — both reuse the same durable import tables and
 * batched queue processor. status ∈ pending | preview | queued | processing |
 * completed | failed. The uploaded file lives on the private disk; the job is
 * processed in bounded batches via Redis queues and is safe to retry (each
 * source row is persisted so idempotency is keyed on row number + SKU). An
 * inventory import additionally binds a default `warehouse_id` (rows may
 * override it per line); opening balances are posted only through the engine.
 */
class ProductImport extends Model
{
    protected $table = 'product_imports';

    protected $fillable = [
        'filename', 'format', 'mode', 'kind', 'warehouse_id', 'status', 'total_rows', 'processed_rows',
        'created_rows', 'updated_rows', 'failed_rows', 'column_map', 'disk', 'stored_path', 'summary', 'initiated_by',
        'source_kind', 'source_url', 'source_state',
    ];

    protected function casts(): array
    {
        return [
            'column_map' => 'array',
            'summary' => 'array',
            'source_state' => 'array',
            'warehouse_id' => 'integer',
            'total_rows' => 'integer',
            'processed_rows' => 'integer',
            'created_rows' => 'integer',
            'updated_rows' => 'integer',
            'failed_rows' => 'integer',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User> */
    public function initiator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'initiated_by');
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }

    /** @return HasMany<ProductImportRow> */
    public function rows(): HasMany
    {
        return $this->hasMany(ProductImportRow::class, 'product_import_id')->orderBy('row_number');
    }
}
