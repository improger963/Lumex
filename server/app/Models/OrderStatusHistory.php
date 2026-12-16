<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Append-only order timeline (§22). No `updated_at` and updates are refused:
 * history is never silently rewritten. `kind` tags which of the four dimensions
 * (or a note/promise amendment) the row describes; `internal` rows stay private.
 */
class OrderStatusHistory extends Model
{
    const UPDATED_AT = null;

    protected $table = 'order_status_history';

    protected $fillable = [
        'order_id', 'kind', 'dimension', 'from_state', 'to_state', 'reason_code', 'note',
        'internal', 'actor_id', 'actor_role', 'request_id', 'metadata', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'metadata' => 'array',
            'internal' => 'boolean',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => false);
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
