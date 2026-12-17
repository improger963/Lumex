<?php

namespace App\Models;

use App\Enums\PostingDirection;
use App\Exceptions\ApiException;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * V8 Finance §09 — Journal line (append-only debit/credit detail).
 *
 * Amount is always positive; {@see PostingDirection} carries the sign so a line
 * is never ambiguous. Lines are immutable once written (§09 / §32) — corrections
 * are made by posting a new mirrored entry, never by editing a line. No
 * updated_at column exists (DATABASE_CONVENTIONS §7).
 */
class FinancialJournalLine extends Model
{
    protected $table = 'financial_journal_lines';

    public $timestamps = false;

    protected $fillable = [
        'journal_entry_id', 'account_id', 'financial_account_id',
        'direction', 'amount_minor', 'currency', 'memo', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'direction' => PostingDirection::class,
            'amount_minor' => 'integer',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $line): void {
            $line->created_at ??= now();
        });

        static::updating(fn () => throw new ApiException(
            statusCode: 409,
            errorCode: 'FINANCE_IMMUTABLE',
            message: 'Journal lines are append-only and cannot be modified.',
        ));

        static::deleting(fn () => throw new ApiException(
            statusCode: 409,
            errorCode: 'FINANCE_IMMUTABLE',
            message: 'Journal lines are append-only and cannot be deleted.',
        ));
    }

    /** @return BelongsTo<FinancialJournalEntry> */
    public function entry(): BelongsTo
    {
        return $this->belongsTo(FinancialJournalEntry::class, 'journal_entry_id');
    }

    /** @return BelongsTo<ChartOfAccount> */
    public function account(): BelongsTo
    {
        return $this->belongsTo(ChartOfAccount::class, 'account_id');
    }

    /** @return BelongsTo<FinancialAccount> */
    public function financialAccount(): BelongsTo
    {
        return $this->belongsTo(FinancialAccount::class, 'financial_account_id');
    }

    public function isDebit(): bool
    {
        return $this->direction === PostingDirection::Debit;
    }
}
