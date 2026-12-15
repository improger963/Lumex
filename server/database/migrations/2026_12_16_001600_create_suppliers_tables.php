<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Procurement §14 / §15 — suppliers, contacts and supplier product mappings.
 *
 * Supplier rows are strictly operational records entered by authorized staff;
 * nothing here is fabricated (§14). Duplicate protection uses the verified
 * tax identifier where one exists (MySQL permits multiple NULLs in a unique
 * index) plus a case-insensitive unique name guard via `name_key`.
 *
 * Supplier data is PRIVATE: no public Resource may read these tables and the
 * public catalog surface never joins them (§14 / §15). supplier_products keeps
 * its own (sellable_type, sellable_id) identity pair so one LUMEX sellable can
 * have many suppliers while supplier SKUs stay supplier-specific (§15).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('suppliers', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 32)->nullable()->unique();     // internal supplier code
            $table->string('name', 180);
            $table->string('name_key', 180)->unique();            // lowercase dedup key (§14)
            $table->string('legal_name', 180)->nullable();        // registered business name
            $table->string('tax_id', 64)->nullable()->unique();   // verified TIN where provided
            $table->string('registration_info')->nullable();      // certificate / registry ref
            $table->string('country_code', 2)->nullable();        // ISO 3166-1 alpha-2
            $table->string('address')->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email')->nullable();
            $table->string('website')->nullable();
            $table->string('payment_terms', 90)->nullable();      // e.g. "net 30", operator text
            $table->string('default_currency', 3)->default('AMD');
            $table->unsignedSmallInteger('lead_time_days_min')->nullable(); // verified lead time
            $table->unsignedSmallInteger('lead_time_days_max')->nullable();
            $table->boolean('is_active')->default(true);
            $table->text('notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('is_active', 'suppliers_active_index');
        });

        Schema::create('supplier_contacts', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('supplier_id')->constrained('suppliers')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('role', 90)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email')->nullable();
            $table->boolean('is_primary')->default(false);
            $table->string('note')->nullable();
            $table->timestampsTz();

            $table->index('supplier_id', 'supplier_contacts_supplier_index');
        });

        Schema::create('supplier_products', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('supplier_id')->constrained('suppliers')->cascadeOnDelete();
            $table->string('sellable_type', 12);                  // product | variant (§04)
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->string('supplier_sku', 120)->nullable();      // supplier-side identifier (§15)
            $table->string('supplier_model', 180)->nullable();
            $table->bigInteger('purchase_price_minor')->nullable(); // confidential; never public
            $table->string('currency', 3)->default('AMD');
            $table->decimal('min_order_qty', 14, 3)->nullable();
            $table->decimal('package_qty', 14, 3)->nullable();    // units per supplier pack
            $table->unsignedSmallInteger('lead_time_days')->nullable(); // verified only
            $table->boolean('is_active')->default(true);
            $table->boolean('is_preferred')->default(false);      // at most one per sellable (action-enforced)
            $table->timestampTz('last_purchased_at')->nullable(); // last verified purchase info
            $table->bigInteger('last_purchase_price_minor')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['supplier_id', 'sellable_type', 'sellable_id'], 'supplier_products_unique');
            $table->index(['sellable_type', 'sellable_id'], 'supplier_products_sellable_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_products');
        Schema::dropIfExists('supplier_contacts');
        Schema::dropIfExists('suppliers');
    }
};
