<?php

namespace App\Models;

use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Catalog category (V3 §05).
 *
 * Hierarchical via parent_id; all text lives in CategoryTranslation. The
 * `MAX_DEPTH` rule and circular-parent guard are enforced in the Actions, not
 * here. Public catalog queries use the `published()` scope which hides
 * unpublished/inactive/archived branches (§05).
 */
class Category extends Model
{
    use HasFactory, HasTranslations, SoftDeletes;

    public const MAX_DEPTH = 4;

    protected $fillable = [
        'parent_id', 'slug', 'image', 'depth', 'sort_order', 'is_active', 'is_published', 'archived_at',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'is_published' => 'boolean',
            'published_at' => 'datetime',
            'archived_at' => 'datetime',
            'deleted_at' => 'datetime',
            'depth' => 'integer',
            'sort_order' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @return BelongsToMany<CategoryTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(CategoryTranslation::class, 'category_id');
    }

    /** @return BelongsTo<Category> */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /** @return HasMany<Category> */
    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id')->orderBy('sort_order');
    }

    /** @return HasMany<Product> */
    public function products(): HasMany
    {
        return $this->hasMany(Product::class, 'category_id');
    }

    /** @return BelongsToMany<AttributeDefinition> */
    public function attributes(): BelongsToMany
    {
        return $this->belongsToMany(AttributeDefinition::class, 'category_attribute')
            ->withPivot(['is_required', 'is_filterable', 'sort_order'])
            ->orderBy('category_attribute.sort_order');
    }

    /** @param  Builder<static>  $query */
    public function scopePublished(Builder $query): void
    {
        $query->where('is_published', true)->where('is_active', true)->whereNull('archived_at');
    }
}
