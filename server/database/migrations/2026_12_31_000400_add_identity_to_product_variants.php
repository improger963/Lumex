<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Unified product/variant creation — variant identity and provenance.
 *
 * Additive only. Nothing is backfilled from the parent, no price is
 * recalculated and no existing row changes meaning:
 *
 *  • `barcode` gives a variant its own scannable identity, the same way `sku`
 *    already does. Nullable, indexed (not UNIQUE): a barcode that was never
 *    recorded must stay NULL ("not recorded") rather than an empty string, and
 *    cross-type collision is refused by UpsertVariant against real rows instead
 *    of by a second unique index that would also fight the legacy data.
 *  • `label` is a localized {hy,ru} name for the variant itself. Without it a
 *    variant can only be described by its combination values, which is enough
 *    for a colour swatch but not for a directory row or a converted product
 *    that keeps its own commercial name.
 *  • `origin_product_id` records that this variant was created by converting an
 *    existing standalone product. The retired product row is never deleted
 *    (orders, invoices, movements and audit rows keep pointing at it), so the
 *    link lives here and is the single source of truth for "this standalone
 *    record became this variant" — see ConvertProductToVariant.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->string('barcode', 64)->nullable()->after('sku');
            $table->json('label')->nullable()->after('combination');
            $table->foreignId('origin_product_id')->nullable()->after('product_id')
                ->constrained('products')->nullOnDelete();
        });

        Schema::table('product_variants', function (Blueprint $table): void {
            $table->index('barcode', 'product_variants_barcode_index');
        });
    }

    public function down(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->dropIndex('product_variants_barcode_index');
        });

        // Refuse to drop provenance while any conversion still depends on it:
        // losing the link would silently orphan the retired product row.
        $linked = DB::table('product_variants')->whereNotNull('origin_product_id')->exists();
        if ($linked) {
            throw new RuntimeException(
                'product_variants.origin_product_id still links converted variants to retired products; '
                .'undo the conversions before rolling this migration back.'
            );
        }

        Schema::table('product_variants', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('origin_product_id');
            $table->dropColumn(['barcode', 'label']);
        });
    }
};
