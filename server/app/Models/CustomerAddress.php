<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * A saved customer address (Backend V6 §10). Armenian address format, one
 * default per user (reconciled in AddressActions under lock). Ownership is
 * always the authenticated user — never cross-account. Snapshots on orders are
 * copied, not referenced, so editing this row never rewrites history (§20).
 */
class CustomerAddress extends Model
{
    use SoftDeletes;

    protected $table = 'customer_addresses';

    protected $fillable = [
        'user_id', 'label', 'recipient_name', 'phone', 'country', 'region', 'city',
        'street', 'building', 'apartment', 'postal_code', 'address_line',
        'delivery_instructions', 'is_default', 'version',
    ];

    protected function casts(): array
    {
        return [
            'is_default' => 'boolean',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
