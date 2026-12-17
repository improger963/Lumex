<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery quote (§23): persisted quotation with revision + expiry.
 * Quotes are authoritative: fee, zone, promised window, restrictions. Revision
 * tracks material changes for checkout re-validation. Expiry prevents stale quotes
 * from being used at placement. Never fabricate dates (§23).
 */
class DeliveryQuote extends Model
{
    protected $table = 'delivery_quotes';

    protected $fillable = [
        'uuid', 'checkout_session_id', 'delivery_method_id', 'delivery_zone_id',
        'fee_minor', 'free_by_threshold', 'free_by_benefit',
        'promised_min_date', 'promised_max_date', 'promised_mode',
        'restrictions', 'revision', 'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'free_by_threshold' => 'boolean',
            'free_by_benefit' => 'boolean',
            'promised_min_date' => 'datetime',
            'promised_max_date' => 'datetime',
            'restrictions' => 'array',
            'revision' => 'integer',
            'expires_at' => 'datetime',
            'fee_minor' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $quote): void {
            $quote->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<CheckoutSession> */
    public function session(): BelongsTo
    {
        return $this->belongsTo(CheckoutSession::class, 'checkout_session_id');
    }

    /** @return BelongsTo<DeliveryMethod> */
    public function method(): BelongsTo
    {
        return $this->belongsTo(DeliveryMethod::class, 'delivery_method_id');
    }

    /** @return BelongsTo<DeliveryZone> */
    public function zone(): BelongsTo
    {
        return $this->belongsTo(DeliveryZone::class, 'delivery_zone_id');
    }
}
