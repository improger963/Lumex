<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Refund (§38-§42): obligation, not settlement.
 * A refund records what must be returned but never proves money was sent back.
 * Status lifecycle: requested → approved → pending_execution → processing → succeeded/failed.
 * Execution requires explicit confirmation; provider refunds are separate from manual.
 * Cumulative refunds cannot exceed eligible captured/collected funds (§38).
 */
class Refund extends Model
{
    protected $table = 'refunds';

    protected $fillable = [
        'uuid', 'order_id', 'payment_intent_id', 'return_request_id',
        'source', 'amount_minor', 'currency', 'status', 'idempotency_key',
        'approved_by_id', 'approved_at', 'executed_by_id', 'executed_at',
        'execution_method', 'provider_ref', 'details', 'version',
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'approved_at' => 'datetime',
            'executed_at' => 'datetime',
            'details' => 'array',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $refund): void {
            $refund->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<PaymentIntent> */
    public function intent(): BelongsTo
    {
        return $this->belongsTo(PaymentIntent::class, 'payment_intent_id');
    }

    /** @return BelongsTo<ReturnRequest> */
    public function returnRequest(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return HasMany<RefundAllocation> */
    public function allocations(): HasMany
    {
        return $this->hasMany(RefundAllocation::class);
    }
}
