<?php

namespace App\Models;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Enums\PostingJobStatus;
use App\Services\Finance\Integration\FinancialPostingCoordinator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * V8.2 Finance §04 — a durable posting intent (transactional outbox row).
 *
 * Written inside the domain transaction; resolved into an immutable journal entry
 * by the FinanceEngine through {@see FinancialPostingCoordinator}.
 * It is bookkeeping, not a financial record: it never stores balances and carries
 * no authority over the ledger — only the posted {@see FinancialJournalEntry} does.
 */
class FinancialPostingJob extends Model
{
    protected $table = 'financial_posting_jobs';

    protected $fillable = [
        'uuid', 'source_domain', 'source_event_id', 'posting_type',
        'source_record_type', 'source_record_id', 'payload', 'status',
        'attempts', 'last_error', 'journal_entry_id', 'actor_id',
        'available_at', 'processed_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'source_domain' => JournalSourceDomain::class,
            'posting_type' => FinancialPostingType::class,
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

    /** @return BelongsTo<FinancialJournalEntry> */
    public function entry(): BelongsTo
    {
        return $this->belongsTo(FinancialJournalEntry::class, 'journal_entry_id');
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function isTerminal(): bool
    {
        return $this->status->isTerminal();
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeDue(Builder $query, ?Carbon $now = null): void
    {
        $query->where('status', PostingJobStatus::Pending->value)
            ->where('available_at', '<=', ($now ?? Carbon::now()));
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeUnresolved(Builder $query): void
    {
        $query->whereIn('status', [
            PostingJobStatus::Pending->value,
            PostingJobStatus::Processing->value,
            PostingJobStatus::Failed->value,
        ]);
    }
}
