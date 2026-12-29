<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One favourited catalog sellable inside a wishlist scope (V10 §2).
 *
 * `owner_key` mirrors the storefront scope exactly (`guest:{visitorId}` or
 * `user:{userId}`). `variant_id` is null for the base product; the generated
 * identity column keeps base-product favourites unique while allowing one row
 * per exact variant.
 */
class WishlistItem extends Model
{
    protected $table = 'wishlist_items';

    protected $fillable = [
        'owner_key', 'product_id', 'variant_id',
    ];

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }
}
