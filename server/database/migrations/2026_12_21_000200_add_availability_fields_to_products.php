<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * BUG-015 — commercial availability and delivery settings belong to the product
 * record, separate from physical stock which stays owned by the inventory
 * engine. All columns are nullable so existing products keep an honest
 * "unspecified" state instead of being backfilled with an invented promise.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            $table->string('availability_type', 20)->nullable()->after('status');
            $table->unsignedSmallInteger('lead_time_days_min')->nullable()->after('availability_type');
            $table->unsignedSmallInteger('lead_time_days_max')->nullable()->after('lead_time_days_min');
            $table->unsignedSmallInteger('handling_days')->nullable()->after('lead_time_days_max');
            $table->boolean('pickup_ready')->nullable()->after('handling_days');
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            $table->dropColumn([
                'availability_type',
                'lead_time_days_min',
                'lead_time_days_max',
                'handling_days',
                'pickup_ready',
            ]);
        });
    }
};
