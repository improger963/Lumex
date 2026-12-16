<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pricing §04 / §07 — price lists, per-sellable list prices, customer pricing
 * assignments and volume tiers.
 *
 * Prices are integer minor units (luma) in the list currency, exactly like V3
 * base prices; nothing here fabricates commercial data (§07). The default
 * retail list is the server mirror of the stored `products.base_price_minor`
 * — a list item only exists when an authorized operator recorded an explicit
 * price, so "no price" never silently becomes zero (§06).
 *
 * Customer pricing assignments are commercial classifications, deliberately
 * separate from RBAC roles (§08): one active assignment per user, history is
 * preserved by revoking (never hard-deleting) prior rows. Volume tiers follow
 * the established Run D ladder semantics — whole-line quantity steps, exact
 * decimal comparisons via App\Support\Qty (§11).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('price_lists', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 40)->unique();          // RETAIL / WHOLESALE / VIP / custom
            $table->string('name', 160);
            $table->string('type', 16);                    // App\Enums\PriceListType
            $table->string('currency', 3)->default('AMD');
            $table->unsignedInteger('priority')->default(100); // lower wins on overlap (§07)
            $table->boolean('is_active')->default(true);
            $table->timestampTz('valid_from')->nullable(); // inclusive effective window
            $table->timestampTz('valid_to')->nullable();
            $table->text('notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['is_active', 'priority'], 'price_lists_active_index');
            $table->index('type', 'price_lists_type_index');
        });

        Schema::create('price_list_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('price_list_id')->constrained('price_lists')->cascadeOnDelete();
            $table->string('sellable_type', 12);           // product | variant (§04 of V4)
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->unsignedBigInteger('unit_price_minor'); // explicit recorded price, never invented
            $table->string('currency', 3)->default('AMD');
            $table->timestampTz('valid_from')->nullable();
            $table->timestampTz('valid_to')->nullable();
            $table->text('note')->nullable();               // admin price memo
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['price_list_id', 'sellable_type', 'sellable_id'], 'price_list_items_unique');
            $table->index(['sellable_type', 'sellable_id'], 'price_list_items_sellable_index');
        });

        Schema::create('customer_pricing_assignments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('group', 16);                   // wholesale | vip (§08 / §10)
            $table->foreignId('price_list_id')->nullable()->constrained('price_lists')->nullOnDelete();
            $table->boolean('is_active')->default(true);
            $table->timestampTz('assigned_at');
            $table->foreignId('assigned_by')->constrained('users')->restrictOnDelete();
            $table->timestampTz('expires_at')->nullable(); // authorized revocation timing
            $table->timestampTz('revoked_at')->nullable();
            $table->foreignId('revoked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('revocation_reason')->nullable();
            $table->text('notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            // One live assignment per customer; history rows stay (revoked).
            $table->index(['user_id', 'is_active'], 'pricing_assignments_user_index');
        });

        Schema::create('volume_price_tiers', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('price_list_id')->nullable()->constrained('price_lists')->cascadeOnDelete();
            $table->string('sellable_type', 12)->nullable(); // null = category-wide step
            $table->unsignedBigInteger('sellable_id')->nullable();
            $table->foreignId('product_id')->nullable()->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->decimal('min_qty', 14, 3);             // exact decimal comparison (§11)
            $table->decimal('max_qty', 14, 3)->nullable(); // inclusive upper bound where capped
            $table->unsignedTinyInteger('percent')->nullable();   // percentage reduction…
            $table->unsignedBigInteger('unit_price_minor')->nullable(); // …or fixed unit price (exactly one)
            $table->string('currency', 3)->nullable();
            $table->string('customer_group', 16)->nullable(); // restrict tier to wholesale|vip
            $table->boolean('is_active')->default(true);
            $table->timestampTz('valid_from')->nullable();
            $table->timestampTz('valid_to')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            // Overlapping (list, sellable, quantity range) combos are refused in the
            // action layer; this index makes the check cheap and selection deterministic.
            $table->index(
                ['price_list_id', 'sellable_type', 'sellable_id', 'min_qty'],
                'volume_tiers_lookup_index',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('volume_price_tiers');
        Schema::dropIfExists('customer_pricing_assignments');
        Schema::dropIfExists('price_list_items');
        Schema::dropIfExists('price_lists');
    }
};
