<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Volume price ladder step (Backend V5 §11).
 *
 * Quantities are exact decimal(14,3) values compared through App\Support\Qty;
 * a benefit is either a percent reduction or a fixed unit price — never both.
 * Semantics stay "whole-line": the tier applies to the entire line quantity
 * (Run D contract), the engine never invents graduated per-unit pricing.
 * sellable columns null = category/list-wide ladder; customer_group null =
 * open to any buyer of the attached list.
 */
class VolumePriceTier extends Model
{
    protected $table = 'volume_price_tiers';

    protected $fillable = [
        'price_list_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'min_qty', 'max_qty', 'percent', 'unit_price_minor', 'currency',
        'customer_group', 'is_active', 'valid_from', 'valid_to', 'version',
        'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'min_qty' => 'decimal:3',
            'max_qty' => 'decimal:3',
            'percent' => 'integer',
            'unit_price_minor' => 'integer',
            'is_active' => 'boolean',
            'valid_from' => 'datetime',
            'valid_to' => 'datetime',
            'version' => 'integer',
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

    public function scopeActive(Builder $query): Builder
    {
        $now = now();

        return $query->where('is_active', true)
            ->where(fn (Builder $q) => $q->whereNull('valid_from')->orWhere('valid_from', '<=', $now))
            ->where(fn (Builder $q) => $q->whereNull('valid_to')->orWhere('valid_to', '>', $now));
    }
}
