<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery zone (§20): country/region/city/locality with priority.
 * Zones are deterministic: lower priority number = higher precedence. No ambiguity
 * is allowed; an address matches exactly one zone per method. Inactive zones are
 * ignored during matching.
 */
class DeliveryZone extends Model
{
    protected $table = 'delivery_zones';

    protected $fillable = [
        'uuid', 'delivery_method_id', 'country', 'region', 'city', 'locality',
        'priority', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'priority' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $zone): void {
            $zone->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<DeliveryMethod> */
    public function method(): BelongsTo
    {
        return $this->belongsTo(DeliveryMethod::class, 'delivery_method_id');
    }
}
