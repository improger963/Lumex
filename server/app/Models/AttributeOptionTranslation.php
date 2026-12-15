<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Localized attribute option label (V3 §09). */
class AttributeOptionTranslation extends Model
{
    protected $table = 'attribute_option_translations';

    protected $fillable = ['attribute_option_id', 'locale', 'label'];

    /** @return BelongsTo<AttributeOption> */
    public function option(): BelongsTo
    {
        return $this->belongsTo(AttributeOption::class, 'attribute_option_id');
    }
}
