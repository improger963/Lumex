<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §04–§05 — hierarchical categories with localized content.
 *
 * categories holds the structural row (parent, slug, ordering, lifecycle);
 * all human-readable text lives in category_translations so Armenian and
 * Russian content stays first-class (docs/backend/ARCHITECTURE.md).
 *
 * Publication status is deliberately separate from is_active: a category can
 * be temporarily hidden (active=false) without un-publishing it, and vice
 * versa. Public catalog endpoints only ever return published, active rows.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('categories', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('parent_id')->nullable()->constrained('categories')->nullOnDelete();
            $table->string('slug', 180)->unique();
            $table->string('image')->nullable();
            $table->unsignedInteger('depth')->default(0);       // cached tree depth (root = 0)
            $table->unsignedInteger('sort_order')->default(0);  // display order within parent
            $table->boolean('is_active')->default(true);        // operator hide/show toggle
            $table->boolean('is_published')->default(false);    // published to the storefront
            $table->timestampTz('published_at')->nullable();
            $table->timestampTz('archived_at')->nullable();
            $table->unsignedInteger('version')->default(1);     // optimistic concurrency
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('parent_id', 'categories_parent_index');
            $table->index(['is_published', 'is_active'], 'categories_visibility_index');
        });

        Schema::create('category_translations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('category_id')->constrained('categories')->cascadeOnDelete();
            $table->string('locale', 5);                        // hy | ru | en
            $table->string('name', 180);
            $table->text('description')->nullable();
            $table->string('seo_title')->nullable();
            $table->string('seo_description', 320)->nullable();
            $table->string('seo_keywords', 320)->nullable();
            $table->timestampsTz();

            $table->unique(['category_id', 'locale'], 'category_translations_unique');
            $table->index('name', 'category_translations_name_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('category_translations');
        Schema::dropIfExists('categories');
    }
};
