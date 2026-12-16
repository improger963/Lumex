<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Cart §05 / §06 / §10 — persistent carts, items and customer addresses.
 *
 * A cart is either guest-owned (opaque `guest_token`, never a predictable id —
 * §05 anti-enumeration) or authenticated (`user_id`, cross-device sync via the
 * unique partial index). One live cart per identity is enforced at the engine
 * layer; `status` fences the lifecycle (active → merged/converted/expired).
 * Items reference the authoritative `(sellable_type, sellable_id)` pair (§04)
 * and never store a client price as truth: `quoted_*` columns are advisory
 * cache of the last server quote and are always re-derived through
 * PricingEngine. Quantities are exact `decimal(14,3)` (V4 money/qty rules).
 *
 * Customer addresses (§10) support the Armenian address format and a
 * single-default-per-user invariant enforced by the engine (a partial unique
 * cannot be expressed portably, so the flag is reconciled in `CartEngine`/
 * `AddressActions` with row locks); deleting an address never touches historical
 * order snapshots, which copy these fields at placement (§20).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_addresses', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('label', 80)->nullable();          // "Home" / "Աշխատավայր"
            $table->string('recipient_name', 160);
            $table->string('phone', 40);
            $table->string('country', 2)->default('AM');      // ISO alpha-2, Armenia-first (§10)
            $table->string('region', 120);                    // marz / administrative region
            $table->string('city', 120);
            $table->string('street', 200)->nullable();
            $table->string('building', 40)->nullable();
            $table->string('apartment', 40)->nullable();
            $table->string('postal_code', 16)->nullable();    // where applicable
            $table->string('address_line', 300);              // single-line rendering
            $table->text('delivery_instructions')->nullable();
            $table->boolean('is_default')->default(false);
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['user_id', 'is_default'], 'customer_addresses_default_index');
        });

        Schema::create('carts', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->nullable()->constrained('users')->cascadeOnDelete();
            $table->string('guest_token', 64)->nullable()->unique(); // opaque owner proof (§05)
            $table->string('status', 16)->default('active');         // active|converted|merged|expired|abandoned
            $table->string('currency', 3)->default('AMD');
            $table->string('coupon_code', 64)->nullable();           // normalized UPPER + trimmed
            $table->text('note')->nullable();
            $table->unsignedBigInteger('merged_into_cart_id')->nullable();
            $table->timestampTz('expires_at')->nullable();           // configurable expiration (§05)
            $table->timestampTz('last_seen_at')->nullable();
            $table->unsignedInteger('version')->default(1);          // optimistic concurrency (§06)
            $table->timestampsTz();

            $table->index(['user_id', 'status'], 'carts_user_index');
            $table->index(['status', 'expires_at'], 'carts_expiry_index');
        });

        Schema::create('cart_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('cart_id')->constrained('carts')->cascadeOnDelete();
            $table->string('sellable_type', 16);              // product | variant
            $table->unsignedBigInteger('sellable_id');
            $table->unsignedBigInteger('product_id');         // owning product (redundant, FK-safe)
            $table->unsignedBigInteger('variant_id')->nullable();
            $table->decimal('quantity', 14, 3)->default('1.000');
            $table->unsignedTinyInteger('max_qty_per_line')->nullable();
            // advisory cache of the last authoritative quote — never trusted as truth (§08)
            $table->bigInteger('quoted_unit_minor')->nullable();
            $table->bigInteger('quoted_line_minor')->nullable();
            $table->string('quoted_currency', 3)->nullable();
            $table->unsignedBigInteger('quoted_pricing_revision')->nullable();
            $table->timestampsTz();

            $table->unique(['cart_id', 'sellable_type', 'sellable_id'], 'cart_items_line_unique');
            $table->index(['sellable_type', 'sellable_id'], 'cart_items_sellable_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cart_items');
        Schema::dropIfExists('carts');
        Schema::dropIfExists('customer_addresses');
    }
};
