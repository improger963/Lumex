<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pricing §18 / §19 — coupons, transactional reservations, redemption history.
 *
 * Codes are stored normalized (upper-case, trimmed) with a unique index so
 * validation is an exact lookup — anti-enumeration is handled at the HTTP
 * layer (rate limit + uniform invalid responses), never by obfuscating rows.
 *
 * A coupon either carries its own typed benefit (percent / fixed amount, the
 * V1 client contract) or delegates to a linked Promotion: `promotion_id` binds
 * a coupon code to the unified engine as a `requires_coupon` condition, so the
 * benefit is computed exactly once by PromotionEngine (§12). Benefits are
 * integer minor units; usage counters are atomic columns paired with
 * `coupon_redemptions` history so limits cannot be raced (§33).
 *
 * Reservations are the V6 checkout boundary only (§19/§39): preview and
 * cart-entry validation NEVER write here. Reservation rows are lockable
 * (`SELECT ... FOR UPDATE` in the action layer), expire on `expires_at`, and
 * replay through `idempotency_key`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('coupons', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 64)->unique();          // normalized UPPER + trimmed at write time
            $table->string('name', 160)->nullable();        // admin label
            $table->foreignId('promotion_id')->nullable()->constrained('promotions')->nullOnDelete();
            $table->string('benefit_type', 16)->nullable(); // percent | fixed | free_shipping | promotion (linked)
            $table->unsignedTinyInteger('percent')->nullable();     // percent benefit operand
            $table->bigInteger('amount_minor')->nullable();         // fixed amount benefit operand
            $table->bigInteger('cap_minor')->nullable();            // discount cap, explicit (§15)
            $table->string('currency', 3)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampTz('starts_at')->nullable();  // evaluated directly (§17 semantics)
            $table->timestampTz('expires_at')->nullable();
            $table->bigInteger('min_subtotal_minor')->nullable(); // cart-level threshold
            $table->unsignedInteger('usage_limit')->nullable();   // global cap, null = unlimited
            $table->unsignedInteger('per_user_limit')->nullable();
            $table->unsignedInteger('used_count')->default(0);    // bumped atomically with redemption rows
            $table->string('customer_group', 16)->nullable();     // restrict to wholesale|vip (§08)
            $table->boolean('first_order_only')->default(false);
            $table->text('internal_notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['is_active', 'starts_at', 'expires_at'], 'coupons_window_index');
        });

        Schema::create('coupon_targets', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('coupon_id')->constrained('coupons')->cascadeOnDelete();
            $table->string('target_type', 16);              // product|variant|category|brand|customer
            $table->unsignedBigInteger('target_id');
            $table->string('target_key', 64)->nullable();    // string-scoped targets (§18)
            $table->boolean('is_exclusion')->default(false); // §18 product/customer restrictions
            $table->timestampsTz();

            $table->unique(['coupon_id', 'target_type', 'target_id', 'is_exclusion'], 'coupon_targets_unique');
            $table->index(['target_type', 'target_id'], 'coupon_targets_lookup_index');
        });

        Schema::create('coupon_reservations', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignId('coupon_id')->constrained('coupons')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('price_quote_id')->nullable()->constrained('price_quotes')->nullOnDelete();
            $table->string('status', 16)->default('reserved'); // reserved|consumed|released|expired
            $table->string('idempotency_key')->unique();        // reservation/replay (§19)
            $table->timestampTz('reserved_at');
            $table->timestampTz('expires_at');                  // holding window for V6 checkout
            $table->timestampTz('consumed_at')->nullable();
            $table->timestampTz('released_at')->nullable();
            $table->string('release_reason')->nullable();
            $table->timestampsTz();

            $table->index(['coupon_id', 'status'], 'coupon_reservations_coupon_index');
            $table->index('expires_at', 'coupon_reservations_expiry_index');
        });

        Schema::create('coupon_redemptions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('coupon_id')->constrained('coupons')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('subject_type', 24)->nullable()->default('quote'); // provenance (§24)
            $table->unsignedBigInteger('subject_id')->nullable();             // V6: order id
            $table->string('reservation_id')->nullable();                     // links the locked reservation
            $table->bigInteger('discount_minor')->default(0);                  // observed benefit
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampTz('redeemed_at');
            $table->timestampsTz();

            // per_user_limit recheck source of truth (history, not just the counter).
            $table->index(['coupon_id', 'user_id'], 'coupon_redemptions_customer_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('coupon_redemptions');
        Schema::dropIfExists('coupon_reservations');
        Schema::dropIfExists('coupon_targets');
        Schema::dropIfExists('coupons');
    }
};
