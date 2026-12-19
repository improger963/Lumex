<?php

namespace App\Models;

use App\Enums\PostingJobStatus;
use App\Services\Finance\Integration\ReceivableIntegrationQueue;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Audit F35 — a durable receivable integration intent (transactional outbox row).
 *
 * Written inside the payment's own DB transaction, keyed on the immutable payment
 * transaction id, and resolved after commit by {@see ReceivableIntegrationQueue}.
 * Like the financial posting jobs it is bookkeeping, not a financial record: it
 * never stores a balance and carries no authority over the ledger.
 */
class ReceivableIntegrationJob extends Model
{
    protected $table = 'receivable_integration_jobs';

    protected $fillable = [
        'uuid', 'kind', 'source_event_id', 'payload', 'status',
        'attempts', 'last_error', 'actor_id', 'available_at',
        'processed_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => PostingJobStatus::class,
            'payload' => 'array',
            'attempts' => 'integer',
            'version' => 'integer',
            'available_at' => 'datetime',
            'processed_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $job): void {
            $job->uuid ??= (string) Str::uuid();
            $job->status ??= PostingJobStatus::Pending;
            $job->available_at ??= Carbon::now();
        });
    }

    /** @return BelongsTo<User, self> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
