<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §09–§10 — category-driven dynamic technical attributes.
 *
 * attribute_definitions is the reusable technical-property catalog (material,
 * connection size, spout reach, ...). Its type drives how a value is stored
 * and filtered (§09). attribute_options backs select / multi_select types.
 * category_attribute binds definitions to categories and carries the
 * per-category knobs (required, filterable, display order) so no
 * category-specific logic is hardcoded (§03).
 *
 * Everything human-readable (labels, option text) is localized through the
 * *_translations tables.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attribute_definitions', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 90)->unique();               // machine key: material, connection_size
            $table->string('type', 24);                          // App\Enums\AttributeType
            $table->string('unit', 24)->nullable();             // mm, bar, l/h for measurement
            $table->boolean('is_filterable')->default(false);
            $table->boolean('is_comparable')->default(false);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestampsTz();

            $table->index('type', 'attribute_definitions_type_index');
        });

        Schema::create('attribute_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('attribute_definition_id')->constrained('attribute_definitions')->cascadeOnDelete();
            $table->string('locale', 5);
            $table->string('label', 180);
            $table->string('unit_label', 40)->nullable();
            $table->timestampsTz();

            $table->unique(['attribute_definition_id', 'locale'], 'attribute_translations_unique');
        });

        Schema::create('attribute_options', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('attribute_definition_id')->constrained('attribute_definitions')->cascadeOnDelete();
            $table->string('value', 120);                        // machine value: brass, chrome, 1_2
            $table->string('color_hex', 9)->nullable();          // swatch support for finish/color
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestampsTz();

            $table->unique(['attribute_definition_id', 'value'], 'attribute_options_unique');
        });

        Schema::create('attribute_option_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('attribute_option_id')->constrained('attribute_options')->cascadeOnDelete();
            $table->string('locale', 5);
            $table->string('label', 180);
            $table->timestampsTz();

            $table->unique(['attribute_option_id', 'locale'], 'attribute_option_translations_unique');
        });

        Schema::create('category_attribute', function (Blueprint $table): void {
            $table->foreignId('category_id')->constrained('categories')->cascadeOnDelete();
            $table->foreignId('attribute_definition_id')->constrained('attribute_definitions')->cascadeOnDelete();
            $table->boolean('is_required')->default(false);      // category-specific validation (§09)
            $table->boolean('is_filterable')->default(true);     // per-category filter override
            $table->unsignedInteger('sort_order')->default(0);   // display order within category
            $table->timestampsTz();

            $table->primary(['category_id', 'attribute_definition_id']);
            $table->index('attribute_definition_id', 'category_attribute_attr_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('category_attribute');
        Schema::dropIfExists('attribute_option_translations');
        Schema::dropIfExists('attribute_options');
        Schema::dropIfExists('attribute_translations');
        Schema::dropIfExists('attribute_definitions');
    }
};
