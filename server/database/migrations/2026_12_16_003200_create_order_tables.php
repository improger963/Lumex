<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Orders §17 / §18 / §19 / §20 — the immutable commercial record.
 *
 * An order carries four INDEPENDENT state dimensions (§21) so a payment is never
 * mistaken for a delivery: `status` (commercial lifecycle), `payment_status`,
 * `fulfillment_status`, `delivery_status`. Identity is a UUID PK plus a unique,
 * sequence-derived customer-facing `order_number` (§17) and a high-entropy
 * `guest_access_token` (§30) — none of which are authorization on their own.
 *
 * Money is integer minor units end to end and the totals are FROZEN: the
 * `order_pricing_snapshots` row and the per-line `order_items` columns are the
 * authoritative record of what was charged (§19). A later catalog, promotion or
 * tax change must never rewrite them (§18). `cost_minor` is the COGS snapshot —
 * confidential, never surfaced to the storefront (§29/§36).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('order_number', 32)->unique();     // ORD-XXXXXX, concurrency-safe
            $table->string('guest_access_token', 64)->nullable()->unique(); // §30 scoped access

            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by_staff_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('source', 24)->default('website'); // website|telephone|whatsapp|...
            $table->string('visitor_id', 64)->nullable();

            // four separate dimensions (§21)
            $table->string('status', 24)->default('pending');  // pending|confirmed|processing|preparing|ready_for_pickup|shipped|delivered|completed|cancelled
            $table->string('payment_status', 16)->default('unpaid'); // unpaid|paid|refunded|partially_refunded
            $table->string('fulfillment_status', 20)->default('unfulfilled'); // unfulfilled|partially_fulfilled|fulfilled
            $table->string('delivery_status', 20)->default('none');   // none|scheduled|dispatched|delivered|returned

            $table->string('payment_method', 40)->nullable();
            $table->string('delivery_method', 40)->nullable();
            $table->string('currency', 3)->default('AMD');

            // authoritative commercial totals (mirror order_pricing_snapshots)
            $table->bigInteger('subtotal_minor')->default(0);
            $table->bigInteger('discount_minor')->default(0);
            $table->bigInteger('tax_minor')->default(0);
            $table->bigInteger('delivery_fee_minor')->default(0);
            $table->bigInteger('total_minor')->default(0);
            $table->unsignedBigInteger('pricing_revision')->nullable();

            $table->string('coupon_code', 64)->nullable();
            $table->string('coupon_reservation_id', 36)->nullable();
            $table->foreignId('checkout_session_id')->nullable()->constrained('checkout_sessions')->nullOnDelete();

            $table->text('customer_note')->nullable();
            $table->timestampTz('placed_at')->nullable();
            $table->timestampTz('confirmed_at')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['user_id', 'status'], 'orders_customer_index');
            $table->index(['status', 'created_at'], 'orders_status_index');
            $table->index(['payment_status', 'fulfillment_status'], 'orders_ops_index');
            $table->index('placed_at', 'orders_placed_index');
        });

        Schema::create('order_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->unsignedBigInteger('product_id')->nullable();
            $table->unsignedBigInteger('variant_id')->nullable();
            $table->string('sellable_type', 16);
            $table->unsignedBigInteger('sellable_id');

            // immutable product snapshot (§18)
            $table->string('sku', 120)->nullable();
            $table->string('manufacturer_model', 160)->nullable();
            $table->string('name_hy', 240);
            $table->string('name_ru', 240);
            $table->json('attributes_snapshot')->nullable();
            $table->json('variant_config_snapshot')->nullable();
            $table->string('image_path', 500)->nullable();
            $table->string('unit', 16)->default('pcs');
            $table->decimal('quantity', 14, 3);

            // authoritative line commercial snapshot (§18/§19)
            $table->bigInteger('unit_base_minor');
            $table->bigInteger('unit_applied_minor');
            $table->bigInteger('line_discount_minor')->default(0);
            $table->bigInteger('cart_allocation_minor')->default(0);
            $table->bigInteger('tax_alloc_minor')->default(0);
            $table->bigInteger('line_total_minor');
            $table->string('currency', 3)->default('AMD');
            $table->bigInteger('cost_minor')->nullable();      // COGS snapshot — confidential
            $table->json('commercial_refs')->nullable();        // price_list/promotion refs (§19)

            // fulfillment counters (§28): ordered vs fulfilled, never over
            $table->decimal('fulfilled_qty', 14, 3)->default('0.000');

            $table->timestampsTz();

            $table->index('order_id', 'order_items_order_index');
            $table->index(['sellable_type', 'sellable_id'], 'order_items_sellable_index');
        });

        Schema::create('order_addresses', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->string('kind', 16)->default('shipping');   // shipping|billing|pickup
            $table->string('recipient_name', 160);
            $table->string('phone', 40);
            $table->string('email', 190)->nullable();
            $table->string('country', 2)->default('AM');
            $table->string('region', 120);
            $table->string('city', 120);
            $table->string('street', 200)->nullable();
            $table->string('building', 40)->nullable();
            $table->string('apartment', 40)->nullable();
            $table->string('postal_code', 16)->nullable();
            $table->string('address_line', 300);
            $table->text('delivery_instructions')->nullable();
            $table->string('delivery_method', 40)->nullable();
            $table->json('delivery_quote')->nullable();        // frozen quotation (§20)
            $table->timestampTz('promised_min_date')->nullable();
            $table->timestampTz('promised_max_date')->nullable();
            $table->string('promised_mode', 16)->nullable();
            $table->timestampsTz();

            $table->index(['order_id', 'kind'], 'order_addresses_order_index');
        });

        Schema::create('order_pricing_snapshots', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->unique()->constrained('orders')->cascadeOnDelete();
            $table->unsignedBigInteger('pricing_revision')->nullable();
            $table->string('customer_group', 16)->nullable();  // resolved classification (§19)
            $table->json('price_list_refs')->nullable();
            $table->json('promotion_refs')->nullable();
            $table->json('coupon_refs')->nullable();
            $table->bigInteger('subtotal_minor');
            $table->bigInteger('discount_minor');
            $table->bigInteger('tax_minor');
            $table->json('tax_breakdown')->nullable();         // §21 mode/rate/net
            $table->bigInteger('delivery_fee_minor')->default(0);
            $table->bigInteger('rounding_minor')->default(0);
            $table->bigInteger('total_minor');
            $table->string('currency', 3)->default('AMD');
            $table->json('lines_snapshot')->nullable();         // full QuoteResult lines
            $table->timestampTz('calculated_at');
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_pricing_snapshots');
        Schema::dropIfExists('order_addresses');
        Schema::dropIfExists('order_items');
        Schema::dropIfExists('orders');
    }
};
