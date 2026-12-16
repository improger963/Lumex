<?php

namespace App\Models;

use App\Enums\PromotionConditionType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Typed promotion condition (Backend V5 §14).
 *
 * Exactly one operand column is populated, chosen by the condition type
 * (`operandColumn()`); validation rejects any other shape, so the engine reads
 * structured data only — no expressions, no dynamic logic (§14).
 */
class PromotionCondition extends Model
{
    protected $table = 'promotion_conditions';

    protected $fillable = [
        'promotion_id', 'type', 'operand_qty', 'operand_minor', 'operand_value',
    ];

    protected function casts(): array
    {
        return [
            'type' => PromotionConditionType::class,
            'operand_qty' => 'decimal:3',
            'operand_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }

    /** The single populated operand for this condition row. */
    public function operand(): int|string|null
    {
        return match ($this->type) {
            PromotionConditionType::MinQuantity => $this->operand_qty,
            PromotionConditionType::MinEligibleSubtotal => $this->operand_minor,
            PromotionConditionType::RequiresCoupon,
            PromotionConditionType::CustomerGroup => $this->operand_value,
        };
    }
}
