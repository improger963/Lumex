<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Payment transaction (§14): append-only financial ledger.
 * Every payment event is recorded here: authorization, capture, cash collection,
 * bank transfer confirmation, refund, correction. Transactions are immutable once
 * written; corrections use compensating entries, never updates. Idempotency keys
 * prevent duplicates. Actor is always logged (admin/customer/system).
 */
class PaymentTransaction extends Model
{
    protected $table = 'payment_transactions';

    /** Append-only ledger: no updated_at column exists (§14). */
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'order_id', 'payment_intent_id', 'payment_attempt_id',
        'actor_id', 'actor_role', 'type', 'amount_minor', 'currency',
        'status', 'provider_ref', 'idempotency_key', 'metadata', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'metadata' => 'array',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $tx): void {
            $tx->uuid ??= (string) Str::uuid();
            $tx->created_at ??= now();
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

    /** @return BelongsTo<PaymentAttempt> */
    public function attempt(): BelongsTo
    {
        return $this->belongsTo(PaymentAttempt::class, 'payment_attempt_id');
    }

    /** @return BelongsTo<User> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
