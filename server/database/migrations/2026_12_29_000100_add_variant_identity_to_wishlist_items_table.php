<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Wishlist rows identify an exact sellable. Existing base-product rows keep a
 * null variant_id; the generated identity column preserves their uniqueness
 * while allowing the same parent's variants to be saved independently.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('wishlist_items')) {
            return;
        }

        $hasVariant = Schema::hasColumn('wishlist_items', 'variant_id');
        if (! $hasVariant) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->unsignedBigInteger('variant_id')->nullable()->after('product_id');
                $table->foreign('variant_id')->references('id')->on('product_variants');
            });
        }

        if (! Schema::hasColumn('wishlist_items', 'sellable_variant_id')) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->unsignedBigInteger('sellable_variant_id')
                    ->storedAs('COALESCE(variant_id, 0)');
            });
        }

        if (Schema::hasIndex('wishlist_items', 'wishlist_items_owner_key_product_id_unique')) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->dropUnique(['owner_key', 'product_id']);
            });
        }

        if (! Schema::hasIndex('wishlist_items', 'wishlist_items_owner_product_sellable_unique')) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->unique(
                    ['owner_key', 'product_id', 'sellable_variant_id'],
                    'wishlist_items_owner_product_sellable_unique',
                );
            });
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('wishlist_items') || ! Schema::hasColumn('wishlist_items', 'variant_id')) {
            return;
        }

        // Rolling back after variants were saved would discard favourites or
        // collapse distinct identities. Refuse rather than destroying user data.
        if (DB::table('wishlist_items')->whereNotNull('variant_id')->exists()) {
            throw new RuntimeException('Cannot roll back variant wishlists while variant favourites exist.');
        }

        if (Schema::hasIndex('wishlist_items', 'wishlist_items_owner_product_sellable_unique')) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->dropUnique('wishlist_items_owner_product_sellable_unique');
            });
        }

        Schema::table('wishlist_items', function (Blueprint $table): void {
            if (Schema::hasColumn('wishlist_items', 'sellable_variant_id')) {
                $table->dropColumn('sellable_variant_id');
            }
            $table->dropConstrainedForeignId('variant_id');
        });

        if (! Schema::hasIndex('wishlist_items', 'wishlist_items_owner_key_product_id_unique')) {
            Schema::table('wishlist_items', function (Blueprint $table): void {
                $table->unique(['owner_key', 'product_id']);
            });
        }
    }
};
