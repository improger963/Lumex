<?php

namespace App\Models;

use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Selectable value backing a select/multi_select attribute (V3 §09). */
class AttributeOption extends Model
{
    use HasFactory, HasTranslations;

    protected $table = 'attribute_options';

    protected $fillable = ['attribute_definition_id', 'value', 'color_hex', 'sort_order'];

    protected function casts(): array
    {
        return ['sort_order' => 'integer'];
    }

    /** @return BelongsTo<AttributeDefinition> */
    public function attribute(): BelongsTo
    {
        return $this->belongsTo(AttributeDefinition::class, 'attribute_definition_id');
    }

    /** @return HasMany<AttributeOptionTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(AttributeOptionTranslation::class, 'attribute_option_id');
    }
}
