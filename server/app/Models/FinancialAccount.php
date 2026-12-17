<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V8 Finance §22 — Settlement account (cash / bank / provider clearing).
 *
 * Its live balance is DERIVED from the journal lines carrying this account id,
 * never edited directly. Confidential fields (bank_reference, holder) stay
 * admin-only and never ride a public projection (§25).
 */
class FinancialAccount extends Model
{
    protected $table = 'financial_accounts';

    protected $fillable = [
        'uuid', 'code', 'name_en', 'name_hy', 'name_ru', 'kind', 'currency',
        'ledger_account_id', 'provider', 'bank_reference', 'account_holder',
        'warehouse_id', 'is_active', 'version', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'name_en' => 'array',
            'name_hy' => 'array',
            'name_ru' => 'array',
            'ledger_account_id' => 'integer',
            'warehouse_id' => 'integer',
            'is_active' => 'boolean',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $account): void {
            $account->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ChartOfAccount> */
    public function ledgerAccount(): BelongsTo
    {
        return $this->belongsTo(ChartOfAccount::class, 'ledger_account_id');
    }

    /** @return BelongsTo<Warehouse> */
    public function warehouse(): BelongsTo
    {
        return $this->belongsTo(Warehouse::class);
    }

    /** @return HasMany<FinancialJournalLine> */
    public function journalLines(): HasMany
    {
        return $this->hasMany(FinancialJournalLine::class, 'financial_account_id');
    }

    public function isCash(): bool
    {
        return $this->kind === 'cash';
    }

    public function isBank(): bool
    {
        return $this->kind === 'bank';
    }

    public function isProviderClearing(): bool
    {
        return $this->kind === 'provider_clearing';
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeActive(Builder $query): void
    {
        $query->where('is_active', true);
    }
}
