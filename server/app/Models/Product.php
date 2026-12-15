<?php

namespace App\Models;

use App\Enums\ProductStatus;
use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Product root (V3 §07–§08).
 *
 * Prices are integer minor units (luma) — see App\Domain\Money. `cost_price_minor`
 * is CONFIDENTIAL and hidden from serialization; it must never appear in a
 * public Resource or cache entry (§07 / §24). There is deliberately no stock
 * column: authoritative inventory is Backend V4 (§23).
 *
 * `identifier` resolution (slug OR sku OR numeric id) is handled by the public
 * catalog controller, not the model.
 */
class Product extends Model
{
    use HasFactory, HasTranslations, SoftDeletes;

    protected $fillable = [
        'sku', 'slug', 'manufacturer_model', 'barcode', 'gtin',
        'category_id', 'brand_id', 'unit', 'package', 'dimensions',
        'base_price_minor', 'cost_price_minor', 'currency', 'status',
        'is_featured', 'sort_order', 'source_refs', 'created_by', 'updated_by',
    ];

    /** Mass-assignment guard: never expose the confidential cost via fill() unless explicitly forced. */
    protected $hidden = ['cost_price_minor', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return [
            'status' => ProductStatus::class,
            'package' => 'array',
            'dimensions' => 'array',
            'source_refs' => 'array',
            'base_price_minor' => 'integer',
            'cost_price_minor' => 'integer',
            'is_featured' => 'boolean',
            'sort_order' => 'integer',
            'version' => 'integer',
            'published_at' => 'datetime',
            'archived_at' => 'datetime',
            'deleted_at' => 'datetime',
        ];
    }

    /* ---------------------------------------------------------------------
     |  Relationships
     | ------------------------------------------------------------------ */

    /** @return HasMany<ProductTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(ProductTranslation::class, 'product_id');
    }

    /** @return BelongsTo<Category> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return BelongsTo<Brand> */
    public function brand(): BelongsTo
    {
        return $this->belongsTo(Brand::class);
    }

    /** @return HasMany<ProductAttributeValue> */
    public function attributeValues(): HasMany
    {
        return $this->hasMany(ProductAttributeValue::class, 'product_id');
    }

    /** @return HasMany<ProductVariant> */
    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class, 'product_id')->orderBy('sort_order');
    }

    /** @return HasMany<ProductImage> */
    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class, 'product_id')->orderBy('sort_order');
    }

    /** Outgoing relations this product declares (§13). @return HasMany<ProductRelation> */
    public function relationsOut(): HasMany
    {
        return $this->hasMany(ProductRelation::class, 'source_product_id');
    }

    /** Incoming relations pointing at this product (§13). @return HasMany<ProductRelation> */
    public function relationsIn(): HasMany
    {
        return $this->hasMany(ProductRelation::class, 'target_product_id');
    }

    /* ---------------------------------------------------------------------
     |  Scopes
     | ------------------------------------------------------------------ */

    /** @param  Builder<static>  $query */
    public function scopePublished(Builder $query): void
    {
        $query->where('status', ProductStatus::Published->value);
    }

    /** @param  Builder<static>  $query */
    public function scopeFeatured(Builder $query): void
    {
        $query->where('is_featured', true);
    }

    /* ---------------------------------------------------------------------
     |  Helpers
     | ------------------------------------------------------------------ */

    public function isPublished(): bool
    {
        return $this->status === ProductStatus::Published;
    }
}
