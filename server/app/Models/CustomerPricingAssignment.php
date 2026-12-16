<?php

namespace App\Models;

use App\Enums\CustomerPricingGroup;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Commercial pricing classification for a customer (Backend V5 §08).
 *
 * Assignments are audited, time-bounded and revocable; history is kept by
 * flipping is_active off (never deleting), so eligibility questions after the
 * fact always have a row to point at. Exactly one active assignment per user
 * is enforced in the action layer (partial-unique semantics MySQL lacks).
 */
class CustomerPricingAssignment extends Model
{
    protected $fillable = [
        'user_id', 'group', 'price_list_id', 'is_active',
        'assigned_at', 'assigned_by', 'expires_at',
        'revoked_at', 'revoked_by', 'revocation_reason', 'notes', 'version',
    ];

    protected function casts(): array
    {
        return [
            'group' => CustomerPricingGroup::class,
            'is_active' => 'boolean',
            'assigned_at' => 'datetime',
            'expires_at' => 'datetime',
            'revoked_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<PriceList> */
    public function priceList(): BelongsTo
    {
        return $this->belongsTo(PriceList::class);
    }

    /** @return BelongsTo<User> */
    public function assigner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }

    public function scopeLive(Builder $query): Builder
    {
        $now = now();

        return $query->where('is_active', true)
            ->where('assigned_at', '<=', $now)
            ->where(fn (Builder $q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', $now));
    }
}
