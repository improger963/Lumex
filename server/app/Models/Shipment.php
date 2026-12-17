<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Shipment (§26-§31): persistent shipment record, independent of order status.
 * A shipment tracks quantities, carrier refs, estimated windows and timestamps.
 * Delivery confirmation does NOT auto-confirm payment (§30). Lifecycle states are
 * explicit: pending → preparing → ready → dispatched → in_transit → out_for_delivery
 * → delivered/delivery_failed/returned/cancelled. Version guards concurrency.
 */
class Shipment extends Model
{
    protected $table = 'shipments';

    protected $fillable = [
        'uuid', 'order_id', 'warehouse_id', 'delivery_method_code', 'shipment_number',
        'status', 'carrier_code', 'tracking_ref', 'address_snapshot',
        'estimated_min_date', 'estimated_max_date', 'dispatched_at', 'delivered_at',
        'delivery_status_reason_code', 'version',
    ];

    protected function casts(): array
    {
        return [
            'address_snapshot' => 'array',
            'estimated_min_date' => 'datetime',
            'estimated_max_date' => 'datetime',
            'dispatched_at' => 'datetime',
            'delivered_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $shipment): void {
            $shipment->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }

    /** @return HasMany<ShipmentItem> */
    public function items(): HasMany
    {
        return $this->hasMany(ShipmentItem::class);
    }

    /** @return HasMany<ShipmentTrackingEvent> */
    public function trackingEvents(): HasMany
    {
        return $this->hasMany(ShipmentTrackingEvent::class);
    }

    /** @return HasMany<DeliveryProof> */
    public function proofs(): HasMany
    {
        return $this->hasMany(DeliveryProof::class);
    }
}
