<?php

namespace App\Models;

use App\Enums\ReservationStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Stock reservation (Backend V4 §10).
 *
 * Reservations fence off available quantity ahead of a future cart/checkout
 * flow (V5+); merely viewing a product never creates one. Lifecycle is
 * active → released | consumed | expired and every transition posts a
 * reservation-only ledger movement under an idempotency key, so the scheduled
 * expiry sweep is safe to re-run.
 */
class InventoryReservation extends Model
{
    protected $fillable = [
        'uuid', 'sellable_type', 'sellable_id', 'product_id', 'variant_id', 'warehouse_id',
        'quantity', 'status', 'reference_type', 'reference_id', 'user_id',
        'expires_at', 'released_at', 'consumed_at', 'expired_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => ReservationStatus::class,
            'expires_at' => 'datetime',
            'released_at' => 'datetime',
            'consumed_at' => 'datetime',
            'expired_at' => 'datetime',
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

    /** @return BelongsTo<User> */
    public function holder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * @param  Builder<self>  $query
     * @return Builder<self>
     */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where('status', ReservationStatus::Active);
    }

    /**
     * @param  Builder<self>  $query
     * @return Builder<self>
     */
    public function scopeDueForExpiry(Builder $query): Builder
    {
        return $query->active()->whereNotNull('expires_at')->where('expires_at', '<=', now());
    }
}
