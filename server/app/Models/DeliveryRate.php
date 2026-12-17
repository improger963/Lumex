<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery rate (§21): fixed/zone/value/weight/dimension tariffs.
 * Rates are explicit, never inferred; product restrictions are enumerated.
 * Free-above threshold zeroes the fee; priority resolves ambiguity when multiple
 * rates match. Money is integer minor; weight/dimension thresholds are optional.
 */
class DeliveryRate extends Model
{
    protected $table = 'delivery_rates';

    protected $fillable = [
        'uuid', 'delivery_method_id', 'delivery_zone_id', 'rate_type',
        'amount_minor', 'threshold_minor', 'threshold_weight_kg',
        'threshold_dimensions_cm', 'free_above_minor', 'product_restrictions',
        'priority', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'threshold_dimensions_cm' => 'array',
            'product_restrictions' => 'array',
            'is_active' => 'boolean',
            'priority' => 'integer',
            'amount_minor' => 'integer',
            'threshold_minor' => 'integer',
            'free_above_minor' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $rate): void {
            $rate->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<DeliveryMethod> */
    public function method(): BelongsTo
    {
        return $this->belongsTo(DeliveryMethod::class, 'delivery_method_id');
    }

    /** @return BelongsTo<DeliveryZone> */
    public function zone(): BelongsTo
    {
        return $this->belongsTo(DeliveryZone::class, 'delivery_zone_id');
    }
}
