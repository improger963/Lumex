<?php

namespace App\Models;

use App\Enums\CountStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Physical inventory count session (Backend V4 §13).
 *
 * Expected quantities are snapshotted when the session starts; approved
 * differences are applied through the adjustment engine on completion, so a
 * count never mutates stock directly and the full history survives.
 */
class InventoryCount extends Model
{
    protected $fillable = [
        'reference_number', 'warehouse_id', 'scope', 'status', 'name', 'notes',
        'counted_by', 'submitted_to', 'approved_by', 'cancelled_by',
        'started_at', 'submitted_at', 'approved_at', 'completed_at', 'cancelled_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => CountStatus::class,
            'started_at' => 'datetime',
            'submitted_at' => 'datetime',
            'approved_at' => 'datetime',
            'completed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }

    /** @return HasMany<InventoryCountItem> */
    public function items(): HasMany
    {
        return $this->hasMany(InventoryCountItem::class, 'inventory_count_id');
    }

    /** @return BelongsTo<User> */
    public function counter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'counted_by');
    }

    /** @return BelongsTo<User> */
    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }
}
