<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pricing §21 / §22 / §24 / §25 / §26 — tax configuration, price history,
 * revision counters and authoritative price quotes.
 *
 * Tax (§21): only configured modes are honored — the V1 client contract modes
 * `vat` (VAT-inclusive extraction, default 20 %), `turnover` (business
 * obligation, never a checkout charge) and `none` are preserved. Rates come
 * from an effective configuration row, never from an unverified constant baked
 * into a checkout path.
 *
 * Price history (§25) is append-only: every authorized price change records
 * previous → new with actor, reason and request correlation. Rows are never
 * edited or deleted, so "previous price" claims always have real provenance.
 *
 * Pricing revisions (§24 / §34) are bumpable counters read by the quote engine
 * and the cache layer; a snapshot quoting an older revision is stale by
 * construction and can be rejected deterministically.
 *
 * Quotes (§22) are the single authoritative pricing output — preview and
 * pre-checkout share the same rows. The `snapshot` payload is the immutable
 * computed breakdown (lines, applied promotions, rejected reasons, tax
 * split); amounts are integer minor units end to end.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tax_configurations', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 160);
            $table->string('mode', 16);                     // App\Enums\TaxMode: vat_inclusive|vat_exclusive|turnover|none
            $table->decimal('rate', 5, 2);                  // percent, e.g. 20.00 — exact, no float math downstream
            $table->string('currency', 3)->default('AMD');
            $table->string('region', 40)->nullable();       // null = applies store-wide
            $table->boolean('is_default')->default(false);  // one active default, enforced in the action layer
            $table->boolean('is_active')->default(true);
            $table->timestampTz('effective_from');          // configurations are versioned by time, not edited
            $table->timestampTz('effective_to')->nullable();
            $table->text('notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['is_active', 'effective_from'], 'tax_configurations_active_index');
        });

        Schema::create('price_history', function (Blueprint $table): void {
            $table->id();
            $table->string('sellable_type', 12);            // product | variant
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->foreignId('price_list_id')->nullable()->constrained('price_lists')->nullOnDelete(); // null = base price
            $table->string('currency', 3)->default('AMD');
            $table->bigInteger('previous_unit_price_minor')->nullable(); // null = first recorded price
            $table->bigInteger('new_unit_price_minor');
            $table->string('source', 16)->default('manual'); // manual|bulk|import|price_list|api
            $table->string('reason')->nullable();
            $table->timestampTz('effective_at');
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('request_id', 64)->nullable();    // correlates with audit_logs
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['sellable_type', 'sellable_id', 'effective_at'], 'price_history_lookup_index');
            $table->index('actor_id', 'price_history_actor_index');
        });

        Schema::create('pricing_revisions', function (Blueprint $table): void {
            $table->id();
            $table->string('key', 64)->unique();            // 'global' plus per-scope keys reserved
            $table->unsignedBigInteger('revision')->default(1);
            $table->timestampTz('bumped_at');
            $table->timestampsTz();
        });

        Schema::create('price_quotes', function (Blueprint $table): void {
            $table->id();
            $table->uuid('public_id')->unique();            // opaque client-facing identifier
            $table->string('reference', 40)->unique();      // PQ-YYYYMM-#### for admin screens
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('purpose', 16)->default('preview'); // preview|cart|checkout (§39 boundary)
            $table->string('currency', 3)->default('AMD');
            $table->unsignedBigInteger('pricing_revision')->default(1); // snapshot staleness guard (§24)
            $table->string('tax_mode', 16)->nullable();     // resolved configuration mode at quote time
            $table->decimal('tax_rate', 5, 2)->nullable();  // resolved rate at quote time
            $table->string('coupon_code', 64)->nullable();  // normalized code if a coupon was applied
            $table->bigInteger('subtotal_minor')->default(0);
            $table->bigInteger('discount_minor')->default(0);
            $table->bigInteger('tax_minor')->default(0);    // informational breakdown (§21)
            $table->bigInteger('total_minor')->default(0);
            $table->json('snapshot');                       // immutable full breakdown (§24)
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampTz('expires_at')->nullable();  // quote validity window
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete(); // admin preview (§26)
            $table->timestampsTz();

            $table->index(['user_id', 'created_at'], 'price_quotes_user_index');
        });

        Schema::create('price_quote_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('price_quote_id')->constrained('price_quotes')->cascadeOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->decimal('quantity', 14, 3);             // exact decimal quantity model (V4)
            $table->bigInteger('unit_base_minor');          // price before promotions/tiers
            $table->bigInteger('unit_final_minor');         // authoritative rounded unit price (§05)
            $table->bigInteger('line_discount_minor')->default(0);
            $table->bigInteger('line_total_minor')->default(0);
            $table->string('price_list_code', 40)->nullable(); // list used for selection, if any
            $table->json('breakdown');                      // applied promotion ids, tier, allocation remainder (§23)
            $table->timestampsTz();

            $table->index('price_quote_id', 'price_quote_items_quote_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('price_quote_items');
        Schema::dropIfExists('price_quotes');
        Schema::dropIfExists('pricing_revisions');
        Schema::dropIfExists('price_history');
        Schema::dropIfExists('tax_configurations');
    }
};
