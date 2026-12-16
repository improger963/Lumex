<?php

namespace App\Models;

use App\Enums\PromotionTargetType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Promotion scope row (Backend V5 §14).
 *
 * Eligibility is "any non-exclusion target matches AND no exclusion for this
 * sellable exists"; customer_group rows scope campaigns to wholesale/VIP
 * buyers (§08). target_id stays an untyped bigint by design — the typed
 * target_type plus the FK-to-domain validation in the action layer keep the
 * table append-cheap while refusing dangling references at write time.
 */
class PromotionTarget extends Model
{
    protected $table = 'promotion_targets';

    protected $fillable = ['promotion_id', 'target_type', 'target_id', 'target_key', 'is_exclusion'];

    protected function casts(): array
    {
        return [
            'target_type' => PromotionTargetType::class,
            'target_id' => 'integer',
            'is_exclusion' => 'boolean',
        ];
    }

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }
}
