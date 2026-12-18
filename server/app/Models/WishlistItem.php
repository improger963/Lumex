<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One favourited catalog product inside a wishlist scope (V10 §2).
 *
 * `owner_key` mirrors the storefront scope exactly (`guest:{visitorId}` or
 * `user:{userId}`); the server stores nothing about *why* a product was
 * favourited, and the unique (owner_key, product_id) pair makes toggling
 * idempotent.
 */
class WishlistItem extends Model
{
    protected $table = 'wishlist_items';

    protected $fillable = [
        'owner_key', 'product_id',
    ];

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
