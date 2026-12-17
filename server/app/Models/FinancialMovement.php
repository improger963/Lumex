<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Single-entry income or expense booked against a settlement FinancialAccount
 * (V8.3 §2). Every recorded movement enqueues a paired double-entry through
 * TreasuryLedger (income_recorded / expense_recorded); voiding reverses it.
 */
class FinancialMovement extends Model
{
    protected $table = 'financial_movements';

    protected $fillable = [
        'uuid', 'movement_number', 'direction', 'category_id', 'financial_account_id',
        'amount_minor', 'currency', 'occurred_at', 'counterparty', 'notes',
        'attachment_ref', 'status', 'recorded_by', 'voided_by', 'voided_at',
        'idempotency_key', 'version',
    ];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'date:Y-m-d',
            'voided_at' => 'datetime',
            'amount_minor' => 'integer',
            'category_id' => 'integer',
            'financial_account_id' => 'integer',
            'recorded_by' => 'integer',
            'voided_by' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<FinancialCategory> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(FinancialCategory::class, 'category_id');
    }

    /** @return BelongsTo<FinancialAccount> */
    public function account(): BelongsTo
    {
        return $this->belongsTo(FinancialAccount::class, 'financial_account_id');
    }

    /** @return BelongsTo<User> */
    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }

    public function isIncome(): bool
    {
        return $this->direction === 'income';
    }

    public function isVoided(): bool
    {
        return $this->status === 'voided';
    }
}
