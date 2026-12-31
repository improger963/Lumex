<?php

namespace App\Models;

use App\Enums\ProductStatus;
use App\Enums\PromotionTargetType;
use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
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
        'availability_type', 'lead_time_days_min', 'lead_time_days_max',
        'handling_days', 'pickup_ready',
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
            'lead_time_days_min' => 'integer',
            'lead_time_days_max' => 'integer',
            'handling_days' => 'integer',
            'pickup_ready' => 'boolean',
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

    /**
     * Customer reviews. Moderation state lives on the row, so every read that
     * faces a shopper must go through withReviewStats() below rather than this
     * relation — the storefront never counts a pending or hidden review.
     *
     * @return HasMany<ProductReview>
     */
    public function reviews(): HasMany
    {
        return $this->hasMany(ProductReview::class, 'product_id');
    }

    /**
     * Campaigns that name this product as a direct (non-exclusion) target.
     *
     * There is no discount column on `products` — Backend V5 §12 folds product
     * discounts into the unified promotion engine, so the Discounts worklist is a
     * projection over `promotion_targets`. `target_id` is an untyped bigint shared
     * by categories, brands and variants, which makes the pivot `target_type`
     * filter mandatory rather than an optimisation; without it a brand whose id
     * collides with a product id would appear here.
     *
     * @return BelongsToMany<Promotion>
     */
    public function promotions(): BelongsToMany
    {
        return $this->belongsToMany(Promotion::class, 'promotion_targets', 'target_id', 'promotion_id')
            ->wherePivot('target_type', PromotionTargetType::Product->value)
            ->wherePivot('is_exclusion', false)
            ->withPivot(['id', 'target_type', 'is_exclusion']);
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

    /**
     * Attach `review_count` / `rating_avg` from APPROVED reviews only.
     *
     * The storefront advertises a rating on cards, rails, the product page and the
     * comparison table, so the counter has to come from the same moderated rows the
     * review list serves. Correlated subqueries keep it to one statement per page
     * and leave the stored product row untouched — a rating is derived, never owned
     * by the catalogue record (§6: nothing is fabricated, nothing is backfilled).
     *
     * @param  Builder<static>  $query
     */
    public function scopeWithReviewStats(Builder $query): void
    {
        $approved = fn (Builder $q): Builder => $q
            ->whereColumn('product_reviews.product_id', 'products.id')
            ->where('product_reviews.status', 'approved');

        $query->addSelect([
            'review_count' => $approved(ProductReview::query())->selectRaw('count(*)'),
            'rating_avg' => $approved(ProductReview::query())->selectRaw('coalesce(avg(product_reviews.rating), 0)'),
        ]);
    }

    /* ---------------------------------------------------------------------
     |  Helpers
     | ------------------------------------------------------------------ */

    public function isPublished(): bool
    {
        return $this->status === ProductStatus::Published;
    }

    /**
     * The permanent, admin-only internal product code (e.g. `LX-10000`).
     *
     * Derived deterministically from the immutable, never-reused primary key
     * rather than stored in its own column: `products.id` is a UNIQUE,
     * AUTO_INCREMENT surrogate that survives editing, archiving and restoring
     * and is never reassigned to another row, so formatting it with the
     * `LX-<id + 9999>` offset already satisfies uniqueness, permanence and
     * non-reuse without a second identifier that could drift out of sync.
     * This is the single authoritative implementation — every surface (admin
     * resource, search, export, price labels) reads this method instead of
     * re-deriving the format itself.
     */
    public function internalCode(): string
    {
        return self::internalCodeFromId((int) $this->id);
    }

    public static function internalCodeFromId(int $id): string
    {
        return sprintf('LX-%d', 9999 + $id);
    }

    /**
     * Reverse of {@see internalCodeFromId()}: the product id an `LX-<n>` code
     * points at, or null when the text is not an internal code at all (e.g. a
     * manufacturer article number, which lives in `sku` and is never
     * `LX-`-formatted by this system).
     *
     * Codes inside the variant band (ProductVariant::CODE_BAND) deliberately
     * answer null: product and variant primary keys overlap, so without the
     * guard `LX-1000001` would resolve to product 990002 and hand an operator
     * typing a variant code the wrong record.
     */
    public static function idFromInternalCode(string $code): ?int
    {
        if (preg_match('/^LX-(\d{1,15})$/i', trim($code), $m) !== 1) {
            return null;
        }
        $id = (int) $m[1] - 9999;
        if ($id >= ProductVariant::CODE_BAND) {
            return null;
        }

        return $id >= 1 ? $id : null;
    }

    /**
     * The variant an `LX-<n>` code inside the variant band points at, or null.
     * Kept beside the product resolver so a single typed or scanned code can be
     * routed to exactly one sellable without guessing which family it came from.
     */
    public static function variantIdFromInternalCode(string $code): ?int
    {
        return ProductVariant::idFromInternalCode($code);
    }
}
