<?php

namespace App\Models;

use App\Enums\AccountClass;
use App\Enums\PostingDirection;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V8 Finance §08 — Chart of accounts node.
 *
 * Hierarchical, localized, class-typed ledger account. Balances are never stored
 * here: they are derived from posted {@see FinancialJournalLine} rows. `is_system`
 * accounts are engine-mapped and cannot be deleted; any account referenced by a
 * posting is protected from deletion (§08) via the restrict FK on journal lines.
 */
class ChartOfAccount extends Model
{
    protected $table = 'chart_of_accounts';

    protected $fillable = [
        'uuid', 'code', 'name_en', 'name_hy', 'name_ru', 'account_class', 'account_type',
        'normal_balance', 'parent_id', 'currency', 'is_system', 'is_postable', 'is_active',
        'opening_balance_minor', 'version', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'name_en' => 'array',
            'name_hy' => 'array',
            'name_ru' => 'array',
            'account_class' => AccountClass::class,
            'normal_balance' => PostingDirection::class,
            'is_system' => 'boolean',
            'is_postable' => 'boolean',
            'is_active' => 'boolean',
            'opening_balance_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $account): void {
            $account->uuid ??= (string) Str::uuid();
            // Normal balance follows the class unless explicitly overridden.
            if ($account->normal_balance === null && $account->account_class !== null) {
                $account->normal_balance = $account->account_class->normalBalance();
            }
        });
    }

    /** @return BelongsTo<ChartOfAccount> */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /** @return HasMany<ChartOfAccount> */
    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    /** @return HasMany<FinancialJournalLine> */
    public function journalLines(): HasMany
    {
        return $this->hasMany(FinancialJournalLine::class, 'account_id');
    }

    /** @return HasMany<FinancialAccount> */
    public function financialAccounts(): HasMany
    {
        return $this->hasMany(FinancialAccount::class, 'ledger_account_id');
    }

    /** Only leaf accounts may receive postings (§08 posting eligibility). */
    public function canReceivePosting(): bool
    {
        return $this->is_active && $this->is_postable;
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeActive(Builder $query): void
    {
        $query->where('is_active', true);
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopePostable(Builder $query): void
    {
        $query->where('is_active', true)->where('is_postable', true);
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeOfClass(Builder $query, ?AccountClass $class): void
    {
        if ($class !== null) {
            $query->where('account_class', $class->value);
        }
    }
}
