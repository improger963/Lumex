<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * CRM follow-up task assigned to a staff member against a customer (V8.3 §3).
 */
class CustomerFollowup extends Model
{
    public const KINDS = ['call', 'email', 'visit', 'quote', 'task'];

    public const STATUSES = ['open', 'in_progress', 'completed', 'cancelled'];

    protected $table = 'customer_followups';

    protected $fillable = [
        'uuid', 'user_id', 'assigned_to', 'created_by', 'kind', 'subject', 'notes',
        'due_at', 'status', 'completed_at', 'priority', 'version',
    ];

    protected function casts(): array
    {
        return [
            'due_at' => 'datetime',
            'completed_at' => 'datetime',
            'priority' => 'integer',
            'user_id' => 'integer',
            'assigned_to' => 'integer',
            'created_by' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<User> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** @return BelongsTo<User> */
    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }

    /** @return BelongsTo<User> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function isOverdue(): bool
    {
        return in_array($this->status, ['open', 'in_progress'], true)
            && $this->due_at !== null
            && $this->due_at->isPast();
    }
}
