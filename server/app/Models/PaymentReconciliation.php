<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Payment reconciliation (§17): manual resolution of mismatches.
 * Reconciliation records expected vs collected vs outstanding amounts for an order.
 * Scope identifies the discrepancy type: expected_collected, duplicate, currency_mismatch.
 * Status is open → resolved/ignored; resolution is explicit, never automated (§17).
 * Details carry the evidence (transaction IDs, provider refs) for audit.
 */
class PaymentReconciliation extends Model
{
    protected $table = 'payment_reconciliations';

    protected $fillable = [
        'uuid', 'order_id', 'scope', 'expected_minor', 'collected_minor',
        'outstanding_minor', 'refunded_minor', 'status', 'resolved_by_id',
        'resolved_at', 'details',
    ];

    protected function casts(): array
    {
        return [
            'expected_minor' => 'integer',
            'collected_minor' => 'integer',
            'outstanding_minor' => 'integer',
            'refunded_minor' => 'integer',
            'resolved_at' => 'datetime',
            'details' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $rec): void {
            $rec->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<User> */
    public function resolvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'resolved_by_id');
    }
}
