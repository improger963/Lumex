<?php

namespace App\Models;

use App\Enums\OrderAllocationStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Order line ↔ InventoryEngine reservation mirror (§23/§24). */
class OrderInventoryAllocation extends Model
{
    protected $table = 'order_inventory_allocations';

    protected $fillable = [
        'order_id', 'order_item_id', 'inventory_reservation_id', 'reservation_uuid',
        'warehouse_id', 'sellable_type', 'sellable_id', 'quantity', 'status',
        'expires_at', 'consumed_at', 'released_at', 'release_reason',
    ];

    protected function casts(): array
    {
        return [
            'status' => OrderAllocationStatus::class,
            'quantity' => 'decimal:3',
            'expires_at' => 'datetime',
            'consumed_at' => 'datetime',
            'released_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<OrderItem> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class, 'order_item_id');
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }
}
