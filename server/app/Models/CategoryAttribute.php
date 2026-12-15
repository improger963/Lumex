<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Category ↔ attribute definition binding (V3 §10).
 *
 * The spec names this pivot as a first-class model because it carries
 * per-category knobs (is_required / is_filterable / sort_order) that drive
 * category-specific validation and facet exposure. The table uses a COMPOSITE
 * primary key (category_id, attribute_definition_id) and no auto-increment id,
 * hence $incrementing = false; the AttachCategoryAttributes Action writes rows
 * through updateOrCreate keyed on the pair. Categories still expose the set via
 * Category::attributes() (belongsToMany withPivot).
 */
class CategoryAttribute extends Model
{
    protected $table = 'category_attribute';

    public $incrementing = false;

    protected $fillable = [
        'category_id', 'attribute_definition_id', 'is_required', 'is_filterable', 'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'is_required' => 'boolean',
            'is_filterable' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /** @return BelongsTo<Category> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return BelongsTo<AttributeDefinition> */
    public function attribute(): BelongsTo
    {
        return $this->belongsTo(AttributeDefinition::class, 'attribute_definition_id');
    }
}
