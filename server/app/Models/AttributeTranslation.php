<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Localized attribute label (V3 §09). */
class AttributeTranslation extends Model
{
    protected $table = 'attribute_translations';

    protected $fillable = ['attribute_definition_id', 'locale', 'label', 'unit_label'];

    /** @return BelongsTo<AttributeDefinition> */
    public function attribute(): BelongsTo
    {
        return $this->belongsTo(AttributeDefinition::class, 'attribute_definition_id');
    }
}
