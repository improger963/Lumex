<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Localized campaign copy for a promotion (Backend V5 §20 / §40). */
class PromotionTranslation extends Model
{
    protected $table = 'promotion_translations';

    protected $fillable = ['promotion_id', 'locale', 'title', 'description'];

    /** @return BelongsTo<Promotion> */
    public function promotion(): BelongsTo
    {
        return $this->belongsTo(Promotion::class);
    }
}
