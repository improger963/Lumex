<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pricing §12 — §17 — the unified promotion engine storage.
 *
 * Product discounts, category/brand promo rules, campaigns and daily offers are
 * ONE concept here (spec §12): a Promotion carries a lifecycle, structured
 * targets (product/variant/category/brand/customer-group, with explicit
 * exclusions), typed conditions and typed benefits — never administrator code,
 * never free-form expressions (§14). Localized campaign title/description live
 * in `promotion_translations` exactly like V3 content (§20 / §40).
 *
 * Monetary benefit values are integer minor units; quantity operands reuse the
 * V4 exact decimal(14,3) model. Usage counters are atomic columns paired with
 * `promotion_usages` history so limits cannot be raced (§33).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('promotions', function (Blueprint $table): void {
            $table->id();
            $table->string('reference', 40)->unique();     // PR-YYYYMM-#### sequence-derived
            $table->string('status', 16)->default('draft'); // App\Enums\PromotionStatus
            $table->unsignedInteger('priority')->default(100); // deterministic conflict order
            $table->boolean('is_exclusive')->default(false); // never stacks with others (§16)
            $table->timestampTz('starts_at')->nullable();    // authoritative effective window
            $table->timestampTz('ends_at')->nullable();      // evaluated directly, not job-gated (§17)
            $table->boolean('is_daily_offer')->default(false); // §20 — same engine, display flags
            $table->unsignedInteger('display_priority')->default(100); // daily-offer ordering
            $table->string('media_ref')->nullable();         // optional approved media reference
            $table->unsignedInteger('usage_limit')->nullable();      // global cap, null = unlimited
            $table->unsignedInteger('per_customer_limit')->nullable();
            $table->unsignedInteger('used_count')->default(0);       // bumped atomically
            $table->text('internal_notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampTz('activated_at')->nullable();
            $table->timestampTz('paused_at')->nullable();
            $table->timestampTz('archived_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['status', 'starts_at', 'ends_at'], 'promotions_window_index');
            $table->index(['is_daily_offer', 'status'], 'promotions_daily_offer_index');
        });

        Schema::create('promotion_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('promotion_id')->constrained('promotions')->cascadeOnDelete();
            $table->string('locale', 5);
            $table->string('title', 180);
            $table->text('description')->nullable();
            $table->timestampsTz();

            $table->unique(['promotion_id', 'locale'], 'promotion_translations_unique');
        });

        Schema::create('promotion_targets', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('promotion_id')->constrained('promotions')->cascadeOnDelete();
            $table->string('target_type', 16);              // product|variant|category|brand|customer_group
            $table->unsignedBigInteger('target_id');
            $table->string('target_key', 64)->nullable();   // string-scoped targets (customer_group name)
            $table->boolean('is_exclusion')->default(false); // explicit product exclusions (§14)
            $table->timestampsTz();

            $table->unique(
                ['promotion_id', 'target_type', 'target_id', 'is_exclusion'],
                'promotion_targets_unique',
            );
            $table->index(['target_type', 'target_id'], 'promotion_targets_lookup_index');
        });

        Schema::create('promotion_conditions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('promotion_id')->constrained('promotions')->cascadeOnDelete();
            $table->string('type', 32);                     // App\Enums\PromotionConditionType
            $table->decimal('operand_qty', 14, 3)->nullable();   // min product quantity
            $table->bigInteger('operand_minor')->nullable();      // min eligible subtotal / amount
            $table->string('operand_value', 64)->nullable();      // coupon code, customer group…
            $table->timestampsTz();

            $table->unique(['promotion_id', 'type'], 'promotion_conditions_unique');
        });

        Schema::create('promotion_benefits', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('promotion_id')->constrained('promotions')->cascadeOnDelete();
            $table->string('type', 24);                     // App\Enums\PromotionBenefitType
            $table->unsignedTinyInteger('percent')->nullable();  // percentage reduction
            $table->bigInteger('amount_minor')->nullable();      // fixed reduction
            $table->bigInteger('sale_price_minor')->nullable();  // fixed promotional price
            $table->bigInteger('cap_minor')->nullable();         // explicit discount cap (§15)
            $table->string('currency', 3)->nullable();
            $table->timestampsTz();

            $table->index('promotion_id', 'promotion_benefits_promotion_index');
        });

        Schema::create('promotion_usages', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('promotion_id')->constrained('promotions')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('subject_type', 24)->nullable()->default('quote'); // provenance (§24)
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->bigInteger('discount_minor')->default(0); // observed benefit (§25 history)
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampTz('counted_at');
            $table->timestampsTz();

            $table->index(['promotion_id', 'user_id'], 'promotion_usages_customer_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('promotion_usages');
        Schema::dropIfExists('promotion_benefits');
        Schema::dropIfExists('promotion_conditions');
        Schema::dropIfExists('promotion_targets');
        Schema::dropIfExists('promotion_translations');
        Schema::dropIfExists('promotions');
    }
};
