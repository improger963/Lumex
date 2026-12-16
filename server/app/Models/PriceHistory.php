<?php

namespace App\Models;

use App\Enums\PriceHistorySource;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Append-only price change record (Backend V5 §25).
 *
 * No updates, no deletes: UPDATE/DELETE are blocked at the model so every
 * "previous price" claim on the storefront has real provenance. Reads are
 * permission-gated (pricing.history) — history is authorized data, not public.
 */
class PriceHistory extends Model
{
    protected $table = 'price_history';

    public const UPDATED_AT = null;

    protected $fillable = [
        'sellable_type', 'sellable_id', 'product_id', 'variant_id', 'price_list_id',
        'currency', 'previous_unit_price_minor', 'new_unit_price_minor',
        'source', 'reason', 'effective_at', 'actor_id', 'request_id',
    ];

    protected function casts(): array
    {
        return [
            'previous_unit_price_minor' => 'integer',
            'new_unit_price_minor' => 'integer',
            'source' => PriceHistorySource::class,
            'effective_at' => 'datetime',
        ];
    }

    /** History is immutable by construction (§25). */
    protected static function booted(): void
    {
        static::updating(fn () => false);
        static::deleting(fn () => false);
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

    /** @return BelongsTo<PriceList> */
    public function priceList(): BelongsTo
    {
        return $this->belongsTo(PriceList::class);
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    /** @param  class-string|string  $type */
    public function scopeForSellable(Builder $query, string $type, int|string $id): Builder
    {
        return $query->where('sellable_type', $type)->where('sellable_id', (int) $id);
    }
}
