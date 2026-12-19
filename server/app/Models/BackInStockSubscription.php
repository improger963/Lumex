<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * "Notify me when this is back" registration on an out-of-stock product.
 *
 * Mirrors BackInStockSubscription in the client types. `notified_at` stays null
 * until staff (or a future stock listener) actually tells the shopper, so the
 * admin list can show what is still owed without inventing a delivery claim.
 */
class BackInStockSubscription extends Model
{
    protected $table = 'back_in_stock_subscriptions';

    protected $fillable = [
        'uuid', 'product_id', 'email', 'phone', 'user_id', 'notified_at',
    ];

    protected function casts(): array
    {
        return [
            'product_id' => 'integer',
            'user_id' => 'integer',
            'notified_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<User> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
