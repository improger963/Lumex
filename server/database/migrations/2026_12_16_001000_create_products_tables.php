<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §07–§08 — products, localized content and typed attribute values.
 *
 * Prices are integer minor units (luma; 1 AMD = 100 luma) per
 * App\Domain\Money — never floats. cost_price_minor is CONFIDENTIAL: it is
 * excluded from every public Resource and cache entry (§07 / §24).
 *
 * Lifecycle status (draft/published/archived) is independent from inventory
 * availability (§07) and from is_featured merchandising (§18). There is no
 * stock column here: authoritative inventory belongs to Backend V4 (§23).
 *
 * product_attribute_values stores one typed column per value kind so MySQL
 * can filter efficiently (§09 / §17) rather than parsing a blob.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('products', function (Blueprint $table): void {
            $table->id();
            $table->string('sku', 90)->unique();                // LX-… stable merchant SKU (§08)
            $table->string('slug', 200)->unique();
            $table->string('manufacturer_model')->nullable();   // verified manufacturer model
            $table->string('barcode', 64)->nullable();           // verified barcode (never invented)
            $table->string('gtin', 64)->nullable();
            $table->foreignId('category_id')->nullable()->constrained('categories')->nullOnDelete();
            $table->foreignId('brand_id')->nullable()->constrained('brands')->nullOnDelete();
            $table->string('unit', 24)->default('pcs');         // unit of measure
            $table->json('package')->nullable();                // { unitsPerPack, packUnit }
            $table->json('dimensions')->nullable();             // verified { width, depth, height, weight, unit }
            $table->unsignedBigInteger('base_price_minor');     // public price (luma)
            $table->unsignedBigInteger('cost_price_minor')->nullable(); // confidential (luma)
            $table->string('currency', 3)->default('AMD');
            $table->string('status', 16)->default('draft');     // App\Enums\ProductStatus
            $table->boolean('is_featured')->default(false);      // merchandising only (§18)
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestampTz('published_at')->nullable();
            $table->timestampTz('archived_at')->nullable();
            $table->json('source_refs')->nullable();            // provenance URLs / import origin
            $table->unsignedInteger('version')->default(1);      // optimistic concurrency
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['status', 'published_at'], 'products_status_index');
            $table->index('category_id', 'products_category_index');
            $table->index('brand_id', 'products_brand_index');
            $table->index('base_price_minor', 'products_price_index');
            $table->index('is_featured', 'products_featured_index');
        });

        Schema::create('product_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('locale', 5);
            $table->string('name', 220);
            $table->text('description')->nullable();
            $table->string('seo_title')->nullable();
            $table->string('seo_description', 320)->nullable();
            $table->string('seo_keywords', 320)->nullable();
            $table->timestampsTz();

            $table->unique(['product_id', 'locale'], 'product_translations_unique');
            $table->index('name', 'product_translations_name_index');
        });

        Schema::create('product_attribute_values', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('attribute_definition_id')->constrained('attribute_definitions')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable();        // set in V4 once variants exist here
            $table->string('value_type', 24);                    // denormalized AttributeType for routing
            $table->text('value_text')->nullable();              // text / measurement literal
            $table->decimal('value_number', 14, 4)->nullable();  // integer / decimal / measurement qty
            $table->boolean('value_bool')->nullable();
            $table->foreignId('value_option_id')->nullable()->constrained('attribute_options')->nullOnDelete();
            $table->json('value_multi')->nullable();            // multi_select option ids
            $table->string('value_unit', 24)->nullable();        // measurement unit override
            $table->timestampsTz();

            $table->unique(['product_id', 'attribute_definition_id', 'variant_id'], 'product_attribute_values_unique');
            $table->index(['attribute_definition_id', 'value_option_id'], 'pav_option_index');
            $table->index(['attribute_definition_id', 'value_number'], 'pav_number_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_attribute_values');
        Schema::dropIfExists('product_translations');
        Schema::dropIfExists('products');
    }
};
