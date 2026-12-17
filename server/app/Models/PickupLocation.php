<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Pickup location (§25): verified address, contact, hours, instructions.
 * Addresses are never invented; they must be explicitly configured. Warehouse
 * association is optional. Inactive locations are hidden from the customer.
 */
class PickupLocation extends Model
{
    protected $table = 'pickup_locations';

    protected $fillable = [
        'uuid', 'name', 'address_line', 'city', 'phone', 'email',
        'hours_hy', 'hours_ru', 'instructions_hy', 'instructions_ru',
        'warehouse_id', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'hours_hy' => 'array',
            'hours_ru' => 'array',
            'instructions_hy' => 'array',
            'instructions_ru' => 'array',
            'is_active' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $location): void {
            $location->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }
}
