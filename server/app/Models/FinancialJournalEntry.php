<?php

namespace App\Models;

use App\Enums\JournalEntryStatus;
use App\Enums\JournalSourceDomain;
use App\Exceptions\ApiException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V8 Finance §09 — Double-entry journal header.
 *
 * A POSTED entry is immutable: total amounts, currency, source stamps and lines
 * can never be rewritten — history is corrected only through a compensating
 * reversal + replacement (§09 / §32). The only permitted mutation after posting
 * is the lifecycle flag `status` (posted → reversed) which reversal performs.
 * ORM-level guards enforce this; the reversal of an amount is a NEW entry.
 */
class FinancialJournalEntry extends Model
{
    protected $table = 'financial_journal_entries';

    protected $fillable = [
        'uuid', 'journal_id', 'entry_number', 'description', 'currency', 'posted_at',
        'financial_period_id', 'source_domain', 'source_record_type', 'source_record_id',
        'source_event_id', 'total_debit_minor', 'total_credit_minor', 'status',
        'reversal_of_entry_id', 'actor_id', 'version',
    ];

    protected function casts(): array
    {
        return [
            'source_domain' => JournalSourceDomain::class,
            'status' => JournalEntryStatus::class,
            'posted_at' => 'datetime',
            'total_debit_minor' => 'integer',
            'total_credit_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    /** Attributes frozen once the entry has been posted. */
    private const IMMUTABLE_WHEN_POSTED = [
        'journal_id', 'entry_number', 'description', 'currency', 'posted_at',
        'financial_period_id', 'source_domain', 'source_record_type', 'source_record_id',
        'source_event_id', 'total_debit_minor', 'total_credit_minor',
        'reversal_of_entry_id', 'actor_id', 'version',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $entry): void {
            $entry->uuid ??= (string) Str::uuid();
        });

        static::updating(function (self $entry): void {
            // Compare the RAW (uncast) stored value: getOriginal() returns the cast
            // enum instance under Laravel's enum casts, which never === a string.
            if ($entry->getRawOriginal('status') === JournalEntryStatus::Posted->value) {
                $blocked = array_intersect(array_keys($entry->getDirty()), self::IMMUTABLE_WHEN_POSTED);
                if ($blocked !== []) {
                    throw new ApiException(
                        statusCode: 409,
                        errorCode: 'FINANCE_IMMUTABLE',
                        message: 'Posted journal entries cannot be modified — reverse and replace instead.',
                        details: ['fields' => array_values($blocked)],
                    );
                }
            }
        });

        static::deleting(function (self $entry): void {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'FINANCE_IMMUTABLE',
                message: 'Journal entries are append-only and cannot be deleted.',
            );
        });
    }

    /** @return BelongsTo<FinancialJournal> */
    public function journal(): BelongsTo
    {
        return $this->belongsTo(FinancialJournal::class, 'journal_id');
    }

    /** @return BelongsTo<FinancialPeriod> */
    public function period(): BelongsTo
    {
        return $this->belongsTo(FinancialPeriod::class, 'financial_period_id');
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    /** @return BelongsTo<FinancialJournalEntry> */
    public function reversalOf(): BelongsTo
    {
        return $this->belongsTo(self::class, 'reversal_of_entry_id');
    }

    /** @return HasMany<FinancialJournalLine> */
    public function lines(): HasMany
    {
        return $this->hasMany(FinancialJournalLine::class, 'journal_entry_id');
    }

    public function isBalanced(): bool
    {
        return $this->total_debit_minor === $this->total_credit_minor
            && $this->total_debit_minor > 0;
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopePosted(Builder $query): void
    {
        $query->where('status', JournalEntryStatus::Posted->value);
    }
}
