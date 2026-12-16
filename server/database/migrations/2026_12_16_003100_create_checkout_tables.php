<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Checkout §11 / §14 — a persistent, explicit-lifecycle checkout session.
 *
 * The CheckoutSession is the durable bridge between a cart and a placed order.
 * It freezes the contact, delivery/payment selections and the last authoritative
 * quote so a reload or a re-quote never loses state, and so the "terms changed,
 * re-confirm" rule (§14) has a versioned place to live. `quote_snapshot` is a
 * copy of `QuoteResult::snapshot()` captured at quote time; order placement
 * re-runs PricingEngine and compares revisions rather than trusting this blob.
 *
 * Delivery and payment are integration boundaries only in V6 (§12/§13): the
 * method ids reference existing configuration, and `delivery_snapshot` stores
 * whatever the delivery service returned (fee/date/ETA) — never invented. No
 * payment provider is contacted and no card data is ever stored.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('checkout_sessions', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();               // opaque checkout id (§11)
            $table->foreignId('cart_id')->nullable()->constrained('carts')->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('guest_token', 64)->nullable(); // guest checkout ownership (§11)

            $table->string('status', 24)->default('open'); // open|quoted|awaiting_confirmation|placed|expired|abandoned
            $table->string('currency', 3)->default('AMD');

            // contact (§11/§14)
            $table->string('contact_name', 160)->nullable();
            $table->string('contact_phone', 40)->nullable();
            $table->string('contact_email', 190)->nullable();

            // selections (§12/§13)
            $table->string('delivery_method', 40)->nullable();
            $table->string('payment_method', 40)->nullable();
            $table->foreignId('customer_address_id')->nullable()->constrained('customer_addresses')->nullOnDelete();

            // authoritative commercial + delivery snapshots (§09/§14/§20)
            $table->json('quote_snapshot')->nullable();
            $table->unsignedBigInteger('quote_pricing_revision')->nullable();
            $table->json('delivery_snapshot')->nullable();   // fee/date/window from delivery svc
            $table->json('payment_snapshot')->nullable();    // method metadata only, no secrets

            $table->foreignId('placed_order_id')->nullable(); // set post-placement (§15)
            $table->timestampTz('expires_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['status', 'expires_at'], 'checkout_expiry_index');
            $table->index('user_id', 'checkout_user_index');
            $table->index('guest_token', 'checkout_guest_index');
            $table->index('cart_id', 'checkout_cart_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('checkout_sessions');
    }
};
