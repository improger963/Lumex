<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Coupon product/customer restriction row (Backend V5 §18).
 *
 * Same shape as PromotionTarget: untyped bigint target_id plus a typed
 * target_type, with target_key reserved for string-scoped rows. A coupon
 * without targets applies to the whole basket; once targets exist, the
 * benefit only counts sellables matching a non-exclusion row and never
 * matching an exclusion row. The action layer refuses dangling references.
 */
class CouponTarget extends Model
{
    protected $table = 'coupon_targets';

    protected $fillable = ['coupon_id', 'target_type', 'target_id', 'target_key', 'is_exclusion'];

    protected function casts(): array
    {
        return [
            'target_id' => 'integer',
            'is_exclusion' => 'boolean',
        ];
    }

    /** @return BelongsTo<Coupon> */
    public function coupon(): BelongsTo
    {
        return $this->belongsTo(Coupon::class);
    }
}
