<?php

namespace App\Models;

use App\Exceptions\ApiException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * Append-only security audit record (identity §16).
 *
 * Updates and deletions are refused at the ORM level — a compliance reviewer
 * must not be able to quietly rewrite history through Eloquent. The DB user
 * used in production should additionally be granted INSERT/SELECT only on
 * this table (documented in docs/backend/IDENTITY_AND_SECURITY.md).
 *
 * Never place passwords, tokens, cookies or other secrets in `metadata`.
 * Callers go through App\Listeners\RecordAuditEvent which enforces the
 * redaction list even before the row is written.
 */
class AuditLog extends Model
{
    protected $table = 'audit_logs';

    public $timestamps = false;

    protected $fillable = [
        'occurred_at',
        'actor_id',
        'actor_email',
        'target_user_id',
        'target_type',
        'target_id',
        'event',
        'request_id',
        'ip_address',
        'user_agent',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'datetime',
            'metadata' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new ApiException(
            statusCode: 409,
            errorCode: 'AUDIT_IMMUTABLE',
            message: 'Audit log records cannot be modified.',
        ));

        static::deleting(fn () => throw new ApiException(
            statusCode: 409,
            errorCode: 'AUDIT_IMMUTABLE',
            message: 'Audit log records cannot be deleted.',
        ));
    }

    /** @param  Builder<static>  $query  */
    public function scopeSince(Builder $query, ?Carbon $since): void
    {
        if ($since !== null) {
            $query->where('occurred_at', '>=', $since);
        }
    }

    /** @param  Builder<static>  $query  */
    public function scopeEvent(Builder $query, ?string $event): void
    {
        if ($event !== null && $event !== '') {
            $query->where('event', $event);
        }
    }

    /** @param  Builder<static>  $query  */
    public function scopeActor(Builder $query, ?int $actorId): void
    {
        if ($actorId !== null) {
            $query->where('actor_id', $actorId);
        }
    }
}
