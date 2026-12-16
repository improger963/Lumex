<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Internal or customer-visible order note (§27/§33). */
class OrderNote extends Model
{
    protected $table = 'order_notes';

    protected $fillable = ['order_id', 'author_id', 'author_role', 'visibility', 'body'];

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
