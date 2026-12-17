<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Payment intent (§09/§10): durable, order-bound, idempotent.
 * An intent is created at order placement and tracks the full payment lifecycle
 * without making external calls inside the DB transaction (§41). Amounts are
 * integer minor; collected/refunded are cumulative counters. Bank reference is
 * private evidence metadata, never exposed to the customer. Version guards
 * optimistic concurrency; expiry is scheduler-driven (§17).
 */
class PaymentIntent extends Model
{
    protected $table = 'payment_intents';

    protected $fillable = [
        'uuid', 'order_id', 'amount_minor', 'collected_minor', 'refunded_minor',
        'currency', 'method_code', 'status', 'expires_at', 'idempotency_key',
        'bank_reference', 'version',
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'collected_minor' => 'integer',
            'refunded_minor' => 'integer',
            'expires_at' => 'datetime',
            'bank_reference' => 'array',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $intent): void {
            $intent->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return HasMany<PaymentAttempt> */
    public function attempts(): HasMany
    {
        return $this->hasMany(PaymentAttempt::class);
    }

    /** @return HasMany<PaymentTransaction> */
    public function transactions(): HasMany
    {
        return $this->hasMany(PaymentTransaction::class);
    }

    /** @return HasMany<PaymentWebhookEvent> */
    public function webhookEvents(): HasMany
    {
        return $this->hasMany(PaymentWebhookEvent::class);
    }

    /** @return HasMany<PaymentEvidence> */
    public function evidence(): HasMany
    {
        return $this->hasMany(PaymentEvidence::class);
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function hasOutstandingBalance(): bool
    {
        return $this->collected_minor < $this->amount_minor;
    }
}
