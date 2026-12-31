<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Sellable variant of a product (V3 §11).
 *
 * `combo_key` is a deterministic, normalized signature of the chosen option
 * combination; the DB unique(product_id, combo_key) prevents duplicate
 * variants. price_delta_minor is a signed AMD-luma adjustment off the base
 * price. No stock lives here — inventory is Backend V4 (§23).
 *
 * A variant is a first-class sellable item, so it carries its own commercial
 * identity: SKU, barcode and (since the unified creation work) its own
 * localized label and internal LUMEX code. The label is optional — when it is
 * absent the storefront/admin derive one from the combination values.
 */
class ProductVariant extends Model
{
    protected $table = 'product_variants';

    /**
     * Start of the numeric band reserved for variant internal codes.
     *
     * Products derive `LX-<id + 9999>` from their own primary key, and variant
     * primary keys overlap product primary keys (variant 1 and product 1 both
     * have id 1). Formatting variants from a disjoint band keeps the two
     * families collision-free by construction instead of by a lookup, and the
     * band is reversible, so a scanned or typed `LX-` code still resolves to
     * exactly one sellable. The band starts at one million, which leaves the
     * product sequence room up to 990 001 rows before the ranges would meet;
     * Product::idFromInternalCode() refuses the band outright so a variant code
     * can never be mistaken for a product id.
     */
    public const CODE_BAND = 1_000_000;

    protected $fillable = [
        'product_id', 'sku', 'barcode', 'combo_key', 'combination', 'label', 'color_hex', 'finish',
        'size', 'dimensions', 'price_delta_minor', 'cost_minor', 'is_active', 'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'combination' => 'array',
            'label' => 'array',
            'dimensions' => 'array',
            'price_delta_minor' => 'integer',
            'cost_minor' => 'integer',
            'is_active' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /**
     * The standalone product this variant was converted from, when it was.
     * The retired product row is never deleted, so historical orders,
     * invoices and inventory movements keep resolving exactly.
     *
     * @return BelongsTo<Product>
     */
    public function originProduct(): BelongsTo
    {
        return $this->belongsTo(Product::class, 'origin_product_id');
    }

    /** @return HasMany<ProductImage> */
    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class, 'variant_id');
    }

    /**
     * The variant's OWN typed specification rows (§09, unified creation §3).
     *
     * Rows with this variant id override the product-level value for the same
     * attribute definition when the storefront merges the family; they never copy
     * it, so a later parent edit still reaches variants that do not refine it.
     *
     * @return HasMany<ProductAttributeValue>
     */
    public function attributeValues(): HasMany
    {
        return $this->hasMany(ProductAttributeValue::class, 'variant_id');
    }

    /**
     * The permanent, admin-only internal code for this variant (e.g.
     * `LX-1000001`). Derived from the immutable primary key, never stored, so
     * it cannot drift — the same contract as Product::internalCode().
     */
    public function internalCode(): string
    {
        return self::internalCodeFromId((int) $this->id);
    }

    public static function internalCodeFromId(int $id): string
    {
        return Product::internalCodeFromId(self::CODE_BAND + $id);
    }

    /**
     * Reverse of {@see internalCodeFromId()}: the variant id an `LX-<n>` code
     * points at, or null when the code is not in the variant band.
     */
    public static function idFromInternalCode(string $code): ?int
    {
        $offset = preg_match('/^LX-(\d{1,15})$/i', trim($code), $m) === 1
            ? (int) $m[1] - 9999
            : 0;
        if ($offset < self::CODE_BAND) {
            return null;
        }
        $id = $offset - self::CODE_BAND;

        return $id >= 1 ? $id : null;
    }
}
