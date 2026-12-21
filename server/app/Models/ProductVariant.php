<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Sellable variant of a product (V3 §11).
 *
 * `combo_key` is a deterministic, normalized signature of the chosen option
 * combination; the DB unique(product_id, combo_key) prevents duplicate
 * variants. price_delta_minor is a signed AMD-luma adjustment off the base
 * price. No stock lives here — inventory is Backend V4 (§23).
 */
class ProductVariant extends Model
{
    protected $table = 'product_variants';

    protected $fillable = [
        'product_id', 'sku', 'combo_key', 'combination', 'color_hex', 'finish',
        'size', 'dimensions', 'price_delta_minor', 'cost_minor', 'is_active', 'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'combination' => 'array',
            'dimensions' => 'array',
            'price_delta_minor' => 'integer',
            'cost_minor' => 'integer',
            'is_active' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return HasMany<ProductImage> */
    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class, 'variant_id');
    }
}
