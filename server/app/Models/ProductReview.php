<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Product review left by a signed-in customer (real-backend parity tranche).
 *
 * Mirrors ProductReview in client/src/services/types.ts. `verified_purchase` is
 * derived once, from real non-cancelled orders, at creation time and is never
 * recomputed afterwards — the same immutability rule the order pricing snapshots
 * follow, so a review keeps saying what was true when it was written.
 *
 * Only `approved` rows are customer-visible; the storefront never sees `pending`
 * or `hidden` content (ProductReviewController restricts the public query to it).
 */
class ProductReview extends Model
{
    public const STATUSES = ['pending', 'approved', 'hidden'];

    protected $table = 'product_reviews';

    protected $fillable = [
        'uuid', 'product_id', 'user_id', 'rating', 'title', 'comment',
        'status', 'verified_purchase', 'moderated_by', 'moderated_at',
    ];

    protected function casts(): array
    {
        return [
            'rating' => 'integer',
            'verified_purchase' => 'boolean',
            'product_id' => 'integer',
            'user_id' => 'integer',
            'moderated_by' => 'integer',
            'moderated_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<User> */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** @return BelongsTo<User> */
    public function moderator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'moderated_by');
    }
}
