<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return receipt (§36): physical return arrival, employee, timestamp.
 * Receipt records who received the returned goods and when. Items snapshot freezes
 * the received quantities at receipt time for audit. No auto-restock occurs here;
 * disposition and inventory movement are separate steps.
 */
class ReturnReceipt extends Model
{
    protected $table = 'return_receipts';

    protected $fillable = [
        'uuid', 'return_request_id', 'received_by_id', 'received_at', 'items_snapshot',
    ];

    protected function casts(): array
    {
        return [
            'received_at' => 'datetime',
            'items_snapshot' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $receipt): void {
            $receipt->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<User> */
    public function receivedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'received_by_id');
    }
}
