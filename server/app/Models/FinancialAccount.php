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

    /**
     * Every relation that keeps the account alive once it carries history.
     * Treasury movements, internal transfers and supplier settlements all point
     * at the account with a restrict FK — the delete guard has to see every one
     * of them, otherwise the row reaches MySQL and fails with a 500.
     *
     * @return HasMany<FinancialMovement, $this>
     */
    public function movements(): HasMany
    {
        return $this->hasMany(FinancialMovement::class, 'financial_account_id');
    }

    /** @return HasMany<FinancialTransfer, $this> */
    public function outgoingTransfers(): HasMany
    {
        return $this->hasMany(FinancialTransfer::class, 'from_account_id');
    }

    /** @return HasMany<FinancialTransfer, $this> */
    public function incomingTransfers(): HasMany
    {
        return $this->hasMany(FinancialTransfer::class, 'to_account_id');
    }

    /** @return HasMany<SupplierPayment, $this> */
    public function supplierPayments(): HasMany
    {
        return $this->hasMany(SupplierPayment::class, 'settlement_account_id');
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
