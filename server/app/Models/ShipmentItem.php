<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * V7 Shipment item (§26): ordered qty vs shipped qty, prevent over-shipment.
 * Each line tracks the ordered quantity from the order item and the actual
 * shipped quantity. Quantities are decimal(14,3); no fractional over-shipment.
 */
class ShipmentItem extends Model
{
    protected $table = 'shipment_items';

    protected $fillable = [
        'shipment_id', 'order_item_id', 'ordered_qty', 'shipped_qty',
    ];

    protected function casts(): array
    {
        return [
            'ordered_qty' => 'decimal:3',
            'shipped_qty' => 'decimal:3',
        ];
    }

    /** @return BelongsTo<Shipment> */
    public function shipment(): BelongsTo
    {
        return $this->belongsTo(Shipment::class);
    }

    /** @return BelongsTo<OrderItem> */
    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }
}
