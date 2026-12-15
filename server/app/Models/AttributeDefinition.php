<?php

namespace App\Models;

use App\Enums\AttributeType;
use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Reusable technical attribute definition (V3 §09–§10).
 *
 * `type` (App\Enums\AttributeType) drives value routing and filtering. Labels
 * are localized via AttributeTranslation; select/multi_select values are
 * backed by AttributeOption rows. Bound to categories through category_attribute.
 */
class AttributeDefinition extends Model
{
    use HasFactory, HasTranslations;

    protected $table = 'attribute_definitions';

    protected $fillable = [
        'code', 'type', 'unit', 'is_filterable', 'is_comparable', 'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'type' => AttributeType::class,
            'is_filterable' => 'boolean',
            'is_comparable' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /** @return HasMany<AttributeTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(AttributeTranslation::class, 'attribute_definition_id');
    }

    /** @return HasMany<AttributeOption> */
    public function options(): HasMany
    {
        return $this->hasMany(AttributeOption::class, 'attribute_definition_id')->orderBy('sort_order');
    }

    /** @return BelongsToMany<Category> */
    public function categories(): BelongsToMany
    {
        return $this->belongsToMany(Category::class, 'category_attribute')
            ->withPivot(['is_required', 'is_filterable', 'sort_order']);
    }
}
