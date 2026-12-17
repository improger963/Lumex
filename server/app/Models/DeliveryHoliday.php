<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery holiday (§22): non-working day, admin-configured.
 * Holidays are never invented; they must be explicitly configured by the merchant.
 * An optional method_id scopes the holiday to a specific delivery method.
 */
class DeliveryHoliday extends Model
{
    protected $table = 'delivery_holidays';

    protected $fillable = [
        'uuid', 'delivery_method_id', 'date', 'name_hy', 'name_ru',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date',
            'name_hy' => 'array',
            'name_ru' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $holiday): void {
            $holiday->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<DeliveryMethod> */
    public function method(): BelongsTo
    {
        return $this->belongsTo(DeliveryMethod::class, 'delivery_method_id');
    }
}
