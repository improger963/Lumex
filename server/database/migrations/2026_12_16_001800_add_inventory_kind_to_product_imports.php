<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inventory §27 — extend the V3 import architecture for inventory imports.
 *
 * Additive only: product_imports gains a `kind` discriminator ('products' is
 * the historical default) and product_import_rows gains a variant link so an
 * inventory import can address variant-level sellables. Opening balances are
 * still written exclusively through the inventory movement engine — the import
 * layer never touches inventory tables directly (§27).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_imports', function (Blueprint $table): void {
            $table->string('kind', 16)->default('products')->after('mode'); // products | inventory
            $table->foreignId('warehouse_id')->nullable()->after('kind')
                ->constrained('warehouses')->nullOnDelete();
        });

        Schema::table('product_import_rows', function (Blueprint $table): void {
            $table->foreignId('variant_id')->nullable()->after('product_id')
                ->constrained('product_variants')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('product_import_rows', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('variant_id');
        });

        Schema::table('product_imports', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('warehouse_id');
            $table->dropColumn('kind');
        });
    }
};
