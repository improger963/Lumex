<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * BUG-013 — the session now remembers WHICH zone the shopper selected, so the
 * authoritative delivery quotation can apply the same zone tariff (region rate
 * override, method default, global free-shipping fallback) that the storefront
 * displays. Nullable: legacy sessions and pickup orders simply carry no zone.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('checkout_sessions', function (Blueprint $table): void {
            $table->string('delivery_region', 120)->nullable()->after('delivery_method');
        });
    }

    public function down(): void
    {
        Schema::table('checkout_sessions', function (Blueprint $table): void {
            $table->dropColumn('delivery_region');
        });
    }
};
