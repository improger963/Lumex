<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Webhook event (§16): provider callback, signature-verified, replay-safe.
 * Events are stored with provider code + event ID (unique constraint prevents
 * replay). Payload is sanitized (no secrets, no card data). Processing status
 * tracks the lifecycle: pending → processed/failed/ignored. Signature hash is
 * the HMAC verification result, never the raw secret.
 */
class PaymentWebhookEvent extends Model
{
    protected $table = 'payment_webhook_events';

    protected $fillable = [
        'uuid', 'payment_intent_id', 'provider_code', 'event_id', 'event_type',
        'payload', 'signature_hash', 'verified_at', 'processed_at',
        'processing_status', 'error_code',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'verified_at' => 'datetime',
            'processed_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $event): void {
            $event->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<PaymentIntent> */
    public function intent(): BelongsTo
    {
        return $this->belongsTo(PaymentIntent::class, 'payment_intent_id');
    }
}
