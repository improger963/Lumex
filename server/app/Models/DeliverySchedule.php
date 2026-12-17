<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery schedule (§22): working days, cutoff, preparation lead, windows.
 * Calendar is Asia/Yerevan; timestamps are stored UTC. No holidays are invented;
 * admin configures them explicitly. Inactive schedules are ignored.
 */
class DeliverySchedule extends Model
{
    protected $table = 'delivery_schedules';

    protected $fillable = [
        'uuid', 'delivery_method_id', 'working_days', 'cutoff_time',
        'preparation_lead_hours', 'windows', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'working_days' => 'array',
            'windows' => 'array',
            'is_active' => 'boolean',
            'preparation_lead_hours' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $schedule): void {
            $schedule->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<DeliveryMethod> */
    public function method(): BelongsTo
    {
        return $this->belongsTo(DeliveryMethod::class, 'delivery_method_id');
    }
}
