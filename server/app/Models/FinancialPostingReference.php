<?php

namespace App\Models;

use App\Enums\JournalSourceDomain;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V8 Finance §10 / §60 — Durable posting reference (idempotency ledger).
 *
 * The unique (source_domain, source_event_id) pair is the DB-backed guard that
 * makes a repeated source event impossible to post twice. Decoupled from the
 * entry row so one source event could later fan out to several entries while the
 * idempotency guarantee holds. Append-only.
 */
class FinancialPostingReference extends Model
{
    protected $table = 'financial_posting_references';

    public $timestamps = false;

    protected $fillable = [
        'uuid', 'source_domain', 'source_event_id', 'journal_entry_id', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'source_domain' => JournalSourceDomain::class,
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $ref): void {
            $ref->uuid ??= (string) Str::uuid();
            $ref->created_at ??= now();
        });
    }

    /** @return BelongsTo<FinancialJournalEntry> */
    public function entry(): BelongsTo
    {
        return $this->belongsTo(FinancialJournalEntry::class, 'journal_entry_id');
    }
}
