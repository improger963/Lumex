<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Shipment tracking event (§29): append-only history, carrier or manual source.
 * Events are immutable once written; source identifies admin/carrier/system.
 * Location is verified carrier location only, never invented. Descriptions are
 * localized (hy/ru). Timestamp is authoritative (occurred_at).
 */
class ShipmentTrackingEvent extends Model
{
    protected $table = 'shipment_tracking_events';

    protected $fillable = [
        'uuid', 'shipment_id', 'source', 'status_code', 'occurred_at',
        'location', 'description_hy', 'description_ru', 'actor_id',
    ];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'datetime',
            'description_hy' => 'array',
            'description_ru' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $event): void {
            $event->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Shipment> */
    public function shipment(): BelongsTo
    {
        return $this->belongsTo(Shipment::class);
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
