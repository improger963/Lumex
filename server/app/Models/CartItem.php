<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One line in a cart (§04). Identity is the authoritative (sellable_type, sellable_id). */
class CartItem extends Model
{
    protected $table = 'cart_items';

    protected $fillable = [
        'cart_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'quantity', 'max_qty_per_line', 'quoted_unit_minor', 'quoted_line_minor',
        'quoted_currency', 'quoted_pricing_revision',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'quoted_unit_minor' => 'integer',
            'quoted_line_minor' => 'integer',
            'quoted_pricing_revision' => 'integer',
        ];
    }

    /** @return BelongsTo<Cart> */
    public function cart(): BelongsTo
    {
        return $this->belongsTo(Cart::class);
    }

    /** Stable per-line key matching the frontend stockLineKey convention. */
    public function lineKey(): string
    {
        return $this->sellable_type.':'.$this->sellable_id;
    }
}
