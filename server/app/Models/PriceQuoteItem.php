<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One priced line inside an immutable quote snapshot (Backend V5 §22 / §23).
 *
 * unit_base_minor is the pre-discount unit price, unit_final_minor the
 * authoritative round-to-10-AMD result; `breakdown` records applied promotion
 * ids, tier hits and the deterministic discount allocation (including who got
 * the remainder cent) so every total re-adds exactly (§23).
 */
class PriceQuoteItem extends Model
{
    protected $table = 'price_quote_items';

    protected $fillable = [
        'price_quote_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'quantity', 'unit_base_minor', 'unit_final_minor',
        'line_discount_minor', 'line_total_minor', 'price_list_code', 'breakdown',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'unit_base_minor' => 'integer',
            'unit_final_minor' => 'integer',
            'line_discount_minor' => 'integer',
            'line_total_minor' => 'integer',
            'breakdown' => 'array',
        ];
    }

    /** @return BelongsTo<PriceQuote> */
    public function quote(): BelongsTo
    {
        return $this->belongsTo(PriceQuote::class, 'price_quote_id');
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
}
