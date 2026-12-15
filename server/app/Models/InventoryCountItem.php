<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One counted line of an inventory count session (Backend V4 §13).
 *
 * difference_qty = counted − expected is recomputed on every count entry; the
 * engine turns approved differences into InventoryAdjustment rows linked here,
 * preserving the full count history.
 */
class InventoryCountItem extends Model
{
    protected $fillable = [
        'inventory_count_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'expected_qty', 'counted_qty', 'difference_qty', 'note', 'adjustment_id',
    ];

    /** @return BelongsTo<InventoryCount> */
    public function count(): BelongsTo
    {
        return $this->belongsTo(InventoryCount::class, 'inventory_count_id');
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<ProductVariant> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }

    /** @return BelongsTo<InventoryAdjustment> */
    public function adjustment(): BelongsTo
    {
        return $this->belongsTo(InventoryAdjustment::class);
    }

    public function hasDiscrepancy(): bool
    {
        return $this->counted_qty !== null
            && (string) $this->counted_qty !== (string) $this->expected_qty;
    }
}
