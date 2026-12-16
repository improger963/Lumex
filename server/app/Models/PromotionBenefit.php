<?php

namespace App\Models;

use App\Enums\PromotionBenefitType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Typed promotion benefit (Backend V5 §15).
 *
 * Exactly one value column applies per type — percent, amount_minor or
 * sale_price_minor — and cap_minor clamps percentage/fixed benefits. All money
 * is integer minor units; the engine rounds once, centrally, to the nearest
 * 10 AMD after all benefit math (§05).
 */
class PromotionBenefit extends Model
{
    protected $table = 'promotion_benefits';

    protected $fillable = [
        'promotion_id', 'type', 'percent', 'amount_minor', 'sale_price_minor',
        'cap_minor', 'currency',
    ];

    protected function casts(): array
    {
        return [
            'type' => PromotionBenefitType::class,
            'percent' => 'integer',
            'amount_minor' => 'integer',
            'sale_price_minor' => 'integer',
            'cap_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }
}
