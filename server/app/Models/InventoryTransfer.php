<?php

namespace App\Models;

use App\Enums\TransferStatus;
use App\Support\Qty;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Warehouse-to-warehouse transfer (Backend V4 §12).
 *
 * In-transit stock is represented explicitly on the items
 * (dispatched_qty − received_qty) and belongs to neither warehouse balance —
 * destination availability never counts goods that have not arrived.
 */
class InventoryTransfer extends Model
{
    protected $fillable = [
        'reference_number', 'from_warehouse_id', 'to_warehouse_id', 'status', 'notes',
        'requested_by', 'approved_by', 'dispatched_by', 'received_by', 'cancelled_by',
        'approved_at', 'dispatched_at', 'received_at', 'cancelled_at', 'cancellation_reason',
    ];

    protected function casts(): array
    {
        return [
            'status' => TransferStatus::class,
            'approved_at' => 'datetime',
            'dispatched_at' => 'datetime',
            'received_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<Warehouse> */
    public function fromWarehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class, 'from_warehouse_id');
    }

    /** @return BelongsTo<Warehouse> */
    public function toWarehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class, 'to_warehouse_id');
    }

    /** @return HasMany<InventoryTransferItem> */
    public function items(): HasMany
    {
        return $this->hasMany(InventoryTransferItem::class, 'transfer_id');
    }

    /** Total units dispatched but not yet received (§12 in-transit). */
    public function inTransitQty(): string
    {
        $total = '0';
        foreach ($this->items as $item) {
            $total = Qty::add($total, $item->inTransitQty());
        }

        return $total;
    }
}
