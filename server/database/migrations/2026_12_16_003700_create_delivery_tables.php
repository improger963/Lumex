<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V7 Delivery §18-§31 — delivery methods, zones, rates, calendar, pickups and quotes.
 *
 * One DeliveryEngine owns all delivery logic: eligibility, zones (deterministic
 * precedence, no ambiguity), tariffs (fixed/zone/value/weight/dimension), calendar
 * (Asia/Yerevan, no invented holidays), pickup locations (verified addresses only)
 * and quotations (revision + expiry, never fabricate dates). No commercial coverage,
 * geographic data or operational schedule is invented (§19-§22); admin configures
 * everything explicitly. Money is integer minor; quantities are decimal(14,3).
 */
return new class extends Migration
{
    public function up(): void
    {
        // §19 — delivery methods with localized names, eligibility and limits.
        Schema::create('delivery_methods', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 40)->unique();
            $table->string('kind', 24);                    // pickup|courier|warehouse_pickup
            $table->json('name_hy');
            $table->json('name_ru');
            $table->json('description_hy')->nullable();
            $table->json('description_ru')->nullable();
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('display_order')->default(0);
            $table->json('compatible_payment_methods')->nullable();
            $table->bigInteger('min_order_minor')->nullable();
            $table->bigInteger('max_weight_kg')->nullable();
            $table->json('max_dimensions_cm')->nullable(); // {length, width, height}
            $table->unsignedInteger('lead_time_days')->nullable();
            $table->json('admin_notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['is_active', 'display_order'], 'delivery_methods_active_index');
        });

        // §20 — zones: country/region/city/locality with priority, deterministic match.
        Schema::create('delivery_zones', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('delivery_method_id')->constrained('delivery_methods')->cascadeOnDelete();
            $table->string('country', 2)->nullable();      // AM
            $table->string('region', 120)->nullable();
            $table->string('city', 120)->nullable();
            $table->string('locality', 160)->nullable();
            $table->unsignedInteger('priority')->default(0); // lower = higher precedence
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->index(['delivery_method_id', 'priority'], 'delivery_zones_method_priority_index');
        });

        // §21 — tariffs: fixed/zone-based, order-value/weight/dimension thresholds.
        Schema::create('delivery_rates', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('delivery_method_id')->constrained('delivery_methods')->cascadeOnDelete();
            $table->foreignId('delivery_zone_id')->nullable()->constrained('delivery_zones')->nullOnDelete();
            $table->string('rate_type', 16);              // fixed|order_value|weight|dimension
            $table->bigInteger('amount_minor')->nullable();
            $table->bigInteger('threshold_minor')->nullable();
            $table->decimal('threshold_weight_kg', 8, 3)->nullable();
            $table->json('threshold_dimensions_cm')->nullable();
            $table->bigInteger('free_above_minor')->nullable();
            $table->json('product_restrictions')->nullable(); // explicit excluded product IDs/categories
            $table->unsignedInteger('priority')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->index(['delivery_method_id', 'is_active'], 'delivery_rates_method_active_index');
        });

        // §22 — calendar: working days, holidays (none invented), cutoffs.
        Schema::create('delivery_schedules', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('delivery_method_id')->constrained('delivery_methods')->cascadeOnDelete();
            $table->json('working_days');                  // [1,2,3,4,5] (Mon-Fri)
            $table->time('cutoff_time')->nullable();       // local time, Asia/Yerevan
            $table->unsignedInteger('preparation_lead_hours')->nullable();
            $table->json('windows')->nullable();           // [{start, end}] per day
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->index('delivery_method_id', 'delivery_schedules_method_index');
        });

        Schema::create('delivery_holidays', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('delivery_method_id')->nullable()->constrained('delivery_methods')->nullOnDelete();
            $table->date('date');
            $table->json('name_hy')->nullable();
            $table->json('name_ru')->nullable();
            $table->timestampsTz();

            $table->index('date', 'delivery_holidays_date_index');
        });

        // §25 — pickup locations: verified addresses, contact, hours, instructions.
        Schema::create('pickup_locations', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('name', 160);
            $table->string('address_line', 300);
            $table->string('city', 120)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email', 190)->nullable();
            $table->json('hours_hy')->nullable();
            $table->json('hours_ru')->nullable();
            $table->json('instructions_hy')->nullable();
            $table->json('instructions_ru')->nullable();
            $table->foreignId('warehouse_id')->nullable()->constrained('warehouses')->nullOnDelete();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->index('is_active', 'pickup_locations_active_index');
        });

        // §23 — quotations: persisted with revision + expiry for checkout integration.
        Schema::create('delivery_quotes', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('checkout_session_id')->nullable()->constrained('checkout_sessions')->nullOnDelete();
            $table->foreignId('delivery_method_id')->constrained('delivery_methods')->cascadeOnDelete();
            $table->foreignId('delivery_zone_id')->nullable()->constrained('delivery_zones')->nullOnDelete();
            $table->bigInteger('fee_minor');
            $table->boolean('free_by_threshold')->default(false);
            $table->boolean('free_by_benefit')->default(false);
            $table->timestampTz('promised_min_date')->nullable();
            $table->timestampTz('promised_max_date')->nullable();
            $table->string('promised_mode', 16)->default('unavailable'); // unavailable|estimated|guaranteed
            $table->json('restrictions')->nullable();
            $table->unsignedBigInteger('revision')->nullable();
            $table->timestampTz('expires_at')->nullable();
            $table->timestampsTz();

            $table->index(['checkout_session_id', 'expires_at'], 'delivery_quotes_session_expiry_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('delivery_quotes');
        Schema::dropIfExists('pickup_locations');
        Schema::dropIfExists('delivery_holidays');
        Schema::dropIfExists('delivery_schedules');
        Schema::dropIfExists('delivery_rates');
        Schema::dropIfExists('delivery_zones');
        Schema::dropIfExists('delivery_methods');
    }
};
