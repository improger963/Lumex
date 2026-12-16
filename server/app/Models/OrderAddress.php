<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Frozen contact/delivery address snapshot on an order (§20). */
class OrderAddress extends Model
{
    protected $table = 'order_addresses';

    protected $fillable = [
        'order_id', 'kind', 'recipient_name', 'phone', 'email', 'country', 'region',
        'city', 'street', 'building', 'apartment', 'postal_code', 'address_line',
        'delivery_instructions', 'delivery_method', 'delivery_quote',
        'promised_min_date', 'promised_max_date', 'promised_mode',
    ];

    protected function casts(): array
    {
        return [
            'delivery_quote' => 'array',
            'promised_min_date' => 'datetime',
            'promised_max_date' => 'datetime',
        ];
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
