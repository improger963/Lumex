<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Per-sellable row of a bulk price operation (Backend V5 §30).
 *
 * proposed_unit_price_minor is the previewed, round-to-10 result; at apply
 * time the current price must still equal the previewed previous price,
 * otherwise the row is Skipped with a reason — operators confirm a diff, not
 * a best-effort recompute.
 */
class PriceBulkOperationItem extends Model
{
    protected $table = 'price_bulk_operation_items';

    protected $fillable = [
        'price_bulk_operation_id', 'sellable_type', 'sellable_id',
        'previous_unit_price_minor', 'proposed_unit_price_minor',
        'status', 'skip_reason',
    ];

    protected function casts(): array
    {
        return [
            'previous_unit_price_minor' => 'integer',
            'proposed_unit_price_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<PriceBulkOperation> */
    public function operation(): BelongsTo
    {
        return $this->belongsTo(PriceBulkOperation::class, 'price_bulk_operation_id');
    }
}
