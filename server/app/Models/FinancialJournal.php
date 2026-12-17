<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V8 Finance §09 — Journal container. The platform ships a single default
 * General Journal; the table allows additional books without a schema change.
 */
class FinancialJournal extends Model
{
    protected $table = 'financial_journals';

    protected $fillable = [
        'uuid', 'code', 'name_en', 'name_hy', 'name_ru', 'is_active', 'version',
    ];

    protected function casts(): array
    {
        return [
            'name_en' => 'array',
            'name_hy' => 'array',
            'name_ru' => 'array',
            'is_active' => 'boolean',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $journal): void {
            $journal->uuid ??= (string) Str::uuid();
        });
    }

    /** @return HasMany<FinancialJournalEntry> */
    public function entries(): HasMany
    {
        return $this->hasMany(FinancialJournalEntry::class, 'journal_id');
    }
}
