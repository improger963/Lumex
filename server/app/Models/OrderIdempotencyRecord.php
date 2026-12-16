<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/** Database-backed placement idempotency (§16). Redis assists but never owns this. */
class OrderIdempotencyRecord extends Model
{
    protected $table = 'order_idempotency_records';

    protected $fillable = [
        'uuid', 'scope_key', 'idempotency_key', 'user_id', 'request_fingerprint', 'status',
        'order_id', 'response_snapshot', 'failure_code', 'completed_at', 'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'response_snapshot' => 'array',
            'completed_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $r): void {
            $r->uuid ??= (string) Str::uuid();
        });
    }

    public function isCompleted(): bool
    {
        return $this->status === 'completed';
    }
}
