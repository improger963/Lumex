<?php

namespace App\Models;

use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Manufacturer brand (V3 §06).
 *
 * `name` is the manufacturer proper noun and is intentionally NOT translated;
 * country/website are verified operator facts, never invented. Descriptions
 * live in BrandTranslation.
 */
class Brand extends Model
{
    use HasFactory, HasTranslations, SoftDeletes;

    protected $fillable = [
        'slug', 'name', 'logo', 'country', 'website', 'is_active', 'is_published', 'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'is_published' => 'boolean',
            'published_at' => 'datetime',
            'deleted_at' => 'datetime',
            'sort_order' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @return HasMany<BrandTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(BrandTranslation::class, 'brand_id');
    }

    /** @return HasMany<Product> */
    public function products(): HasMany
    {
        return $this->hasMany(Product::class, 'brand_id');
    }

    /** @param  Builder<static>  $query */
    public function scopePublished(Builder $query): void
    {
        $query->where('is_published', true)->where('is_active', true);
    }
}
