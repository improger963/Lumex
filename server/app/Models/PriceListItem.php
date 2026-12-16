<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Explicit per-sellable price inside a price list (Backend V5 §07).
 *
 * unit_price_minor is a recorded integer minor amount — the row only exists
 * when an authorized operator set it, so absence means "fall through to the
 * next list or base price", never zero (§06). One row per (list, sellable);
 * an optional per-item window narrows the parent list's validity.
 */
class PriceListItem extends Model
{
    protected $fillable = [
        'price_list_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'unit_price_minor', 'currency', 'valid_from', 'valid_to', 'note',
        'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'unit_price_minor' => 'integer',
            'valid_from' => 'datetime',
            'valid_to' => 'datetime',
        ];
    }

    /** @return BelongsTo<PriceList> */
    public function list(): BelongsTo
    {
        return $this->belongsTo(PriceList::class, 'price_list_id');
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<ProductVariant> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class, 'variant_id');
    }

    /** @param  class-string|string  $type */
    public function scopeSellable(Builder $query, string $type, int|string $id): Builder
    {
        return $query->where('sellable_type', $type)->where('sellable_id', (int) $id);
    }
}
