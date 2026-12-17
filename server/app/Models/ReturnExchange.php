<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return exchange (§43): replacement product/quantity, price difference.
 * An exchange records the original return reference, replacement product/variant/qty,
 * and the price difference (positive = customer pays, negative = refund owed).
 * Obligation type identifies whether a refund or additional payment is required.
 * Replacement order is optional (may be created later via normal checkout).
 */
class ReturnExchange extends Model
{
    protected $table = 'return_exchanges';

    protected $fillable = [
        'uuid', 'return_request_id', 'replacement_order_id',
        'replacement_product_id', 'replacement_variant_id', 'replacement_qty',
        'price_difference_minor', 'obligation_type', 'version',
    ];

    protected function casts(): array
    {
        return [
            'replacement_qty' => 'decimal:3',
            'price_difference_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $exchange): void {
            $exchange->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<Order> */
    public function replacementOrder(): BelongsTo
    {
        return $this->belongsTo(Order::class, 'replacement_order_id');
    }
}
