<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 01 product simplification — per-variant purchase cost.
 *
 * Additive and nullable: an AMD minor-unit bigInteger mirroring the product
 * cost column semantics. Existing variants keep NULL ("not recorded"); no row
 * is backfilled, no price is recalculated and nothing is derived from the
 * parent product. Cost is acquisition data: it is projected for the admin
 * surface only and never reaches a public response.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->bigInteger('cost_minor')->nullable()->after('price_delta_minor');
        });
    }

    public function down(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->dropColumn('cost_minor');
        });
    }
};
