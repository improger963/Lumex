<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Delivery method (§19): configurable, localized, eligibility-aware.
 * Methods are disabled until configured; zones, rates and calendar are explicit.
 * No commercial coverage or operational schedule is invented (§19-§22).
 */
class DeliveryMethod extends Model
{
    protected $table = 'delivery_methods';

    protected $fillable = [
        'uuid', 'code', 'kind', 'name_hy', 'name_ru', 'description_hy', 'description_ru',
        'is_active', 'display_order', 'compatible_payment_methods', 'min_order_minor',
        'max_weight_kg', 'max_dimensions_cm', 'lead_time_days', 'admin_notes', 'version',
    ];

    protected function casts(): array
    {
        return [
            'name_hy' => 'array',
            'name_ru' => 'array',
            'description_hy' => 'array',
            'description_ru' => 'array',
            'is_active' => 'boolean',
            'compatible_payment_methods' => 'array',
            'max_dimensions_cm' => 'array',
            'admin_notes' => 'array',
            'min_order_minor' => 'integer',
            'max_weight_kg' => 'integer',
            'lead_time_days' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $method): void {
            $method->uuid ??= (string) Str::uuid();
        });
    }

    /** @return HasMany<DeliveryZone> */
    public function zones(): HasMany
    {
        return $this->hasMany(DeliveryZone::class);
    }

    /** @return HasMany<DeliveryRate> */
    public function rates(): HasMany
    {
        return $this->hasMany(DeliveryRate::class);
    }

    /** @return HasMany<DeliverySchedule> */
    public function schedules(): HasMany
    {
        return $this->hasMany(DeliverySchedule::class);
    }
}
