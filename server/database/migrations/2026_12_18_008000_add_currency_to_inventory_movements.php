<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Repair migration (§5 local activation, v10-10 E2E).
 *
 * The dev database created `inventory_movements` from an earlier revision of
 * 2026_12_16_001400_create_inventory_core_tables.php, before the cost-currency
 * column was declared, so the recorded migration no longer matches the live
 * schema and stock adjustments with a unit cost failed with SQLSTATE 42S22.
 * This migration is idempotent: it is a no-op on databases built from the
 * current create migration and only adds the column where it drifted away.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('inventory_movements', 'currency')) {
            Schema::table('inventory_movements', function (Blueprint $table): void {
                $table->string('currency', 3)->nullable()->after('unit_cost_minor');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('inventory_movements', 'currency')) {
            Schema::table('inventory_movements', function (Blueprint $table): void {
                $table->dropColumn('currency');
            });
        }
    }
};
