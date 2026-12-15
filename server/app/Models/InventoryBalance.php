<?php

namespace App\Models;

use App\Support\Qty;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Authoritative stock balance per sellable item and warehouse (V4 §04 / §06).
 *
 * `sellable_type` + `sellable_id` form the unambiguous identity pair enforced
 * by the unique(sellable_type, sellable_id, warehouse_id) index; product_id /
 * variant_id are kept in lockstep by the inventory engine. A product that has
 * variants must never own balances — the engine refuses those writes (§04).
 *
 * MySQL is the source of truth: rows are only ever touched inside a
 * transaction with lockForUpdate, and available is always derived
 * (on_hand − reserved), never stored and never trusted from the client.
 * `avg_cost_minor` carries the moving weighted average (nullable: unverified
 * cost is explicitly absent, never fabricated — §19).
 */
class InventoryBalance extends Model
{
    public const SELLABLE_PRODUCT = 'product';

    public const SELLABLE_VARIANT = 'variant';

    protected $fillable = [
        'sellable_type', 'sellable_id', 'product_id', 'variant_id', 'warehouse_id',
        'on_hand_qty', 'reserved_qty', 'incoming_qty',
        'reorder_qty', 'min_stock_qty', 'max_stock_qty',
        'avg_cost_minor', 'currency', 'cost_verified_at',
    ];

    protected function casts(): array
    {
        return [
            'avg_cost_minor' => 'integer',
            'cost_verified_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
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

    /** Derived availability (§06): available = on-hand − reserved. */
    public function availableQty(): string
    {
        return Qty::sub((string) $this->on_hand_qty, (string) $this->reserved_qty);
    }

    public function isLowStock(): bool
    {
        $threshold = $this->reorder_qty ?? $this->min_stock_qty;

        return $threshold !== null
            && Qty::lte($this->availableQty(), (string) $threshold)
            && ! Qty::isZero($this->availableQty());
    }

    public function isOutOfStock(): bool
    {
        return Qty::lte($this->availableQty(), '0');
    }

    /**
     * @param  Builder<self>  $query
     * @return Builder<self>
     */
    public function scopeForSellable(Builder $query, string $type, int|string $id): Builder
    {
        return $query->where('sellable_type', $type)->where('sellable_id', (int) $id);
    }
}
