<?php

namespace App\Models;

use App\Enums\AdjustmentReason;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Authorized stock adjustment record (Backend V4 §11).
 *
 * The row documents *why* a balance changed; the quantity itself only ever
 * moves through the engine, which links the resulting ledger row via
 * movement_id. Direct edits of inventory_balances are structurally
 * impossible through the API — this table is the manual write path.
 */
class InventoryAdjustment extends Model
{
    protected $fillable = [
        'warehouse_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'delta_qty', 'reason', 'note', 'document_path', 'movement_id', 'actor_id', 'idempotency_key',
    ];

    protected function casts(): array
    {
        return [
            'reason' => AdjustmentReason::class,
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

    /** @return BelongsTo<InventoryMovement> */
    public function movement(): BelongsTo
    {
        return $this->belongsTo(InventoryMovement::class);
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
