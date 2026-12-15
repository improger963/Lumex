<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §11–§13 — product variants, media and relationships.
 *
 * Variants (§11): combo_key is a normalized, deterministic signature of the
 * selected options so duplicate variant combinations are refused at the DB
 * level. No stock columns live here — inventory is Backend V4 (§23).
 *
 * Images (§12): files are stored through the Laravel Filesystem disks; we keep
 * only the path + disk + metadata. alt is localized JSON ({hy,ru}) so screen
 * readers and SEO get the right language.
 *
 * Relations (§13): directional-capable, typed edges between two products with a
 * `verified` flag — only verified relations may be presented as technically
 * compatible (§13). Self references and duplicates are refused.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_variants', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('sku', 110)->unique();               // variant-specific SKU
            $table->string('combo_key', 190);                    // normalized option-combination signature
            $table->json('combination')->nullable();             // { attr_code: option_value, ... }
            $table->string('color_hex', 9)->nullable();
            $table->string('finish', 90)->nullable();
            $table->string('size', 60)->nullable();
            $table->json('dimensions')->nullable();
            $table->bigInteger('price_delta_minor')->default(0); // signed AMD delta from base
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestampsTz();

            $table->unique(['product_id', 'combo_key'], 'product_variants_combo_unique');
            $table->index('product_id', 'product_variants_product_index');
        });

        Schema::create('product_images', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->string('disk', 24)->default('public');       // local | public | s3 (§12 future)
            $table->string('path');                              // safe generated storage path
            $table->string('type', 24)->default('gallery');      // primary|gallery|technical|detail
            $table->json('alt')->nullable();                     // { hy, ru } localized alt text
            $table->unsignedInteger('width')->nullable();        // actual image dimensions
            $table->unsignedInteger('height')->nullable();
            $table->unsignedInteger('bytes')->nullable();
            $table->string('mime', 64)->nullable();
            $table->unsignedInteger('sort_order')->default(0);
            $table->string('source_url')->nullable();            // provenance (never internal network)
            $table->timestampsTz();

            $table->index(['product_id', 'type'], 'product_images_product_type_index');
            $table->index('variant_id', 'product_images_variant_index');
        });

        Schema::create('product_relations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('source_product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('target_product_id')->constrained('products')->cascadeOnDelete();
            $table->string('relation_type', 32);                 // related|accessory|compatible|replacement|complementary|required_component
            $table->boolean('is_directional')->default(true);
            $table->boolean('is_verified')->default(false);      // §13: only verified => "compatible"
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('priority')->default(0);
            $table->json('compatibility_notes')->nullable();     // { hy, ru }
            $table->string('verification_source')->nullable();   // where the compatibility was confirmed
            $table->timestampsTz();

            $table->unique(['source_product_id', 'target_product_id', 'relation_type'], 'product_relations_unique');
            $table->index('target_product_id', 'product_relations_target_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_relations');
        Schema::dropIfExists('product_images');
        Schema::dropIfExists('product_variants');
    }
};
