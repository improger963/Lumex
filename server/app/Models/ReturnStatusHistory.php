<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return status history (§35): immutable transition record.
 * Each status change is recorded with from/to states, reason code, actor and metadata.
 * History is append-only; no updates or deletes. Actor role identifies admin/customer/system.
 * Timestamp is authoritative (created_at).
 */
class ReturnStatusHistory extends Model
{
    protected $table = 'return_status_history';

    /** Append-only history: no updated_at column exists (§35). */
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'return_request_id', 'from_state', 'to_state',
        'reason_code', 'actor_id', 'actor_role', 'metadata', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'metadata' => 'array',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $history): void {
            $history->uuid ??= (string) Str::uuid();
            $history->created_at ??= now();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
