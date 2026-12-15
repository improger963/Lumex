<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §06 — manufacturer brands.
 *
 * The manufacturer proper noun (`name`) is NOT translated — it is stored on
 * the structural row so uniqueness and slugs stay stable. Marketing copy
 * (description) and SEO metadata are localized in brand_translations.
 *
 * country and website are "verified" fields: they are operator-entered facts,
 * never invented by seeders or imports (§06 / §21 honesty rules).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('brands', function (Blueprint $table): void {
            $table->id();
            $table->string('slug', 180)->unique();
            $table->string('name', 180);                        // manufacturer legal/trade name
            $table->string('logo')->nullable();
            $table->string('country', 90)->nullable();          // verified manufacturer country
            $table->string('website')->nullable();              // verified official website
            $table->boolean('is_active')->default(true);
            $table->boolean('is_published')->default(false);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestampTz('published_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['is_published', 'is_active'], 'brands_visibility_index');
            $table->index('name', 'brands_name_index');
        });

        Schema::create('brand_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('brand_id')->constrained('brands')->cascadeOnDelete();
            $table->string('locale', 5);
            $table->text('description')->nullable();
            $table->string('seo_title')->nullable();
            $table->string('seo_description', 320)->nullable();
            $table->string('seo_keywords', 320)->nullable();
            $table->timestampsTz();

            $table->unique(['brand_id', 'locale'], 'brand_translations_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('brand_translations');
        Schema::dropIfExists('brands');
    }
};
