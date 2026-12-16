<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Atomic promotion usage record (Backend V5 §16 / §33).
 *
 * One row per counted application (idempotent via idempotency_key replay);
 * promotions.used_count is bumped in the same transaction. subject_type/
 * subject_id carry provenance — 'quote' now, order ids at the V6 boundary —
 * and per_customer_limit rechecks count these rows, not just the counter.
 */
class PromotionUsage extends Model
{
    protected $table = 'promotion_usages';

    protected $fillable = [
        'promotion_id', 'user_id', 'subject_type', 'subject_id',
        'discount_minor', 'idempotency_key', 'counted_at',
    ];

    protected function casts(): array
    {
        return [
            'subject_id' => 'integer',
            'discount_minor' => 'integer',
            'counted_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
