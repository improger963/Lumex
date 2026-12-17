<?php

namespace App\Models;

use App\Enums\FinancialCategoryKind;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * Income/expense category (V8.3 §2).
 *
 * A category maps to a real postable ChartOfAccount leaf; the posting rule
 * refuses to book if the mapping is missing. System categories are seeded and
 * protected from deletion; user categories are soft-disabled via is_active.
 */
class FinancialCategory extends Model
{
    protected $table = 'financial_categories';

    protected $fillable = [
        'uuid', 'code', 'kind', 'name_en', 'name_hy', 'name_ru',
        'ledger_account_id', 'is_system', 'is_active', 'sort_order', 'version',
    ];

    protected function casts(): array
    {
        return [
            'kind' => FinancialCategoryKind::class,
            'is_system' => 'boolean',
            'is_active' => 'boolean',
            'ledger_account_id' => 'integer',
            'sort_order' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ChartOfAccount> */
    public function ledgerAccount(): BelongsTo
    {
        return $this->belongsTo(ChartOfAccount::class, 'ledger_account_id');
    }

    /** @return HasMany<FinancialMovement> */
    public function movements(): HasMany
    {
        return $this->hasMany(FinancialMovement::class, 'category_id');
    }
}
