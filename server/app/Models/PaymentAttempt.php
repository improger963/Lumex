<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Payment attempt (§10): one try at collecting money via a provider.
 * Each attempt tracks provider ref, amount, status, failure reason and timestamps.
 * A single intent can have multiple attempts (retries); the latest successful
 * attempt is authoritative. Provider metadata is sanitized, never exposes secrets.
 */
class PaymentAttempt extends Model
{
    protected $table = 'payment_attempts';

    protected $fillable = [
        'uuid', 'payment_intent_id', 'provider_code', 'provider_ref', 'amount_minor',
        'status', 'failure_reason_code', 'authorized_at', 'captured_at', 'failed_at',
        'provider_metadata',
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'authorized_at' => 'datetime',
            'captured_at' => 'datetime',
            'failed_at' => 'datetime',
            'provider_metadata' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $attempt): void {
            $attempt->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<PaymentIntent> */
    public function intent(): BelongsTo
    {
        return $this->belongsTo(PaymentIntent::class, 'payment_intent_id');
    }
}
