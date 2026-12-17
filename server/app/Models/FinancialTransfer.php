<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Internal transfer between two FinancialAccounts (V8.3 §2). Only `posted`
 * transfers emit a journal entry (internal_transfer_executed); pending rows are
 * drafts and cancelled rows never post.
 */
class FinancialTransfer extends Model
{
    protected $table = 'financial_transfers';

    protected $fillable = [
        'uuid', 'transfer_number', 'from_account_id', 'to_account_id',
        'amount_minor', 'currency', 'occurred_at', 'notes', 'status',
        'created_by', 'posted_by', 'posted_at', 'idempotency_key', 'version',
    ];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'date:Y-m-d',
            'posted_at' => 'datetime',
            'amount_minor' => 'integer',
            'from_account_id' => 'integer',
            'to_account_id' => 'integer',
            'created_by' => 'integer',
            'posted_by' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<FinancialAccount> */
    public function fromAccount(): BelongsTo
    {
        return $this->belongsTo(FinancialAccount::class, 'from_account_id');
    }

    /** @return BelongsTo<FinancialAccount> */
    public function toAccount(): BelongsTo
    {
        return $this->belongsTo(FinancialAccount::class, 'to_account_id');
    }

    /** @return BelongsTo<User> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
