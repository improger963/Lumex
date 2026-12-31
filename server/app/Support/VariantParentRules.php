<?php

namespace App\Support;

use App\Enums\ProductStatus;
use App\Models\Product;
use App\Models\ProductVariant;

/**
 * The single authority on whether a product may act as a PARENT for another
 * sellable (unified product/variant creation, admin form + TAB.am import +
 * product-to-variant conversion).
 *
 * A variant is exactly one level deep, so the rules are identity rules and not
 * per-screen heuristics: a candidate parent must exist, must not be the record
 * being attached, must not be archived (an archived parent hides its whole
 * family) and must not itself be a converted product — those rows already live
 * inside another family and nesting them would make the catalog graph a tree
 * the projections cannot resolve.
 *
 * Every caller receives the same machine-readable `catalog.errors.*` codes, so
 * the admin picker, the importer preview and the conversion dialog can never
 * disagree about what is allowed.
 */
final class VariantParentRules
{
    /**
     * Blocking codes for attaching `$subject` under `$parent`.
     *
     * @return list<string> empty when the pairing is legal
     */
    public static function blockers(?Product $parent, ?Product $subject = null): array
    {
        if ($parent === null) {
            return ['CONVERSION_PARENT_NOT_FOUND'];
        }

        $codes = [];

        if ($subject !== null && (int) $parent->id === (int) $subject->id) {
            $codes[] = 'CONVERSION_SELF_PARENT';
        }
        if ($parent->status === ProductStatus::Archived) {
            $codes[] = 'CONVERSION_PARENT_ARCHIVED';
        }
        // A converted product lives on as a variant of somebody else; using it as a
        // parent again would nest two variant families.
        if (self::isConvertedVariant($parent)) {
            $codes[] = 'CONVERSION_PARENT_IS_VARIANT';
        }

        return $codes;
    }

    /** Whether this product row is itself retained provenance of a variant. */
    public static function isConvertedVariant(Product $product): bool
    {
        return ProductVariant::query()->where('origin_product_id', $product->id)->exists();
    }

    /** The variant a product was converted into, when such a conversion happened. */
    public static function convertedVariant(Product $product): ?ProductVariant
    {
        /** @var ProductVariant|null $variant */
        $variant = ProductVariant::query()
            ->where('origin_product_id', $product->id)
            ->orderBy('id')
            ->first();

        return $variant;
    }

    /**
     * A source that still owns its own variant family cannot be moved wholesale:
     * each of its children would have to be re-parented explicitly.
     */
    public static function hasOwnVariants(Product $product): bool
    {
        return $product->relationLoaded('variants')
            ? $product->variants->isNotEmpty()
            : ProductVariant::query()->where('product_id', $product->id)->exists();
    }

    /**
     * Translated messages for a blocker list, in order.
     *
     * @param  list<string>  $codes
     * @return list<string>
     */
    public static function messages(array $codes): array
    {
        return array_values(array_map(
            static fn (string $code): string => (string) __('catalog.errors.'.$code),
            array_values(array_unique($codes)),
        ));
    }
}
