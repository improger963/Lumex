<?php

namespace App\Models;

use App\Enums\SupplierReturnStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Inventory-side supplier return (Backend V4 §18).
 *
 * Returning goods posts an authorized stock-issue movement referencing the
 * original receipt where known. Refunds, supplier payments and accounting
 * entries are explicitly out of scope — the return only preserves the
 * references future financial reconciliation will need (§18).
 */
class SupplierReturn extends Model
{
    protected $fillable = [
        'return_number', 'supplier_id', 'warehouse_id', 'goods_receipt_id', 'status',
        'reason', 'notes', 'issued_by', 'issued_at', 'idempotency_key',
    ];

    protected function casts(): array
    {
        return [
            'status' => SupplierReturnStatus::class,
            'issued_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }

    /** @return BelongsTo<GoodsReceipt> */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(GoodsReceipt::class, 'goods_receipt_id');
    }

    /** @return HasMany<SupplierReturnItem> */
    public function items(): HasMany
    {
        return $this->hasMany(SupplierReturnItem::class);
    }

    /** @return BelongsTo<User> */
    public function issuer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'issued_by');
    }
}
