<?php

namespace App\Models;

use App\Enums\MovementType;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Append-only inventory ledger row (Backend V4 §08).
 *
 * No updated_at, no soft deletes: history is never rewritten. Every row
 * snapshots the before/after on-hand and reserved balances, the acting user,
 * the source document and an optional idempotency key so a retried request or
 * job replays instead of double-posting (§09). Mistakes are fixed through
 * compensating movements referencing the original row.
 */
class InventoryMovement extends Model
{
    public const UPDATED_AT = null;

    /** UUID primary key (§08): keep the application-generated id, never an int. */
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id', 'warehouse_id',
        'type', 'is_physical', 'quantity',
        'on_hand_before', 'on_hand_after', 'reserved_before', 'reserved_after',
        'unit_cost_minor', 'currency', 'reference_type', 'reference_id', 'reference_number',
        'actor_id', 'reason', 'note', 'idempotency_key', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'type' => MovementType::class,
            'is_physical' => 'boolean',
            'unit_cost_minor' => 'integer',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $movement): void {
            $movement->id ??= (string) Str::uuid();
        });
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
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    /**
     * @param  Builder<self>  $query
     * @return Builder<self>
     */
    public function scopeForSellable(Builder $query, string $type, int|string $id): Builder
    {
        return $query->where('sellable_type', $type)->where('sellable_id', (int) $id);
    }
}
