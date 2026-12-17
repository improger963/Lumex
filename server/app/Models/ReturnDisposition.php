<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return disposition (§36): resellable|damaged|defective|quarantine|supplier_return|disposal.
 * Disposition records the fate of each returned item line. Resellable stock is restocked
 * via InventoryEngine CustomerReturn at original cost_minor (§37); non-sellable is
 * quarantined/disposed, never exposed as available. Quantity is decimal(14,3).
 */
class ReturnDisposition extends Model
{
    protected $table = 'return_dispositions';

    protected $fillable = [
        'uuid', 'return_request_id', 'return_item_id', 'disposition_type',
        'quantity', 'decided_by_id', 'decided_at', 'notes',
        'restocked_at', 'restocked_movement_id',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'decided_at' => 'datetime',
            'restocked_at' => 'datetime',
            'notes' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $disposition): void {
            $disposition->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<ReturnItem> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(ReturnItem::class, 'return_item_id');
    }

    /** @return BelongsTo<User> */
    public function decidedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by_id');
    }
}
