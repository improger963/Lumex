<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TAB.am private staging tables (supplied review dataset).
 *
 * The operator-supplied catalog-review.csv / pages.csv evidence is loaded by the
 * local-only `lumex:tabam:stage` command into these PRIVATE tables — never through
 * the public catalog upload path and never into products directly. The staging set
 * is the offline source the queued TAB.am run walks in resumable groups of ten;
 * approval still goes through product_import_rows → ApproveTabAmImport only.
 *
 * Identity is the canonical detail URL when one exists, otherwise the listing
 * page + position (rows lacking a detail URL are reconciled through their listing,
 * never fabricated). The TAB code is an audit column, never a key: rows whose TAB
 * codes coincide are preserved side by side (conflict_flags records the collision).
 *
 * Fully additive: no existing table or row is touched.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tabam_staging_pages', function (Blueprint $table): void {
            $table->id();
            $table->string('section', 190);                 // human section label from pages.csv
            $table->string('url', 500)->unique('tabam_staging_pages_url_unique');
            $table->unsignedInteger('cards')->default(0);   // card count observed on this listing page
            $table->timestampsTz();
            $table->index('section', 'tabam_staging_pages_section_index');
        });

        Schema::create('tabam_staging_rows', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('row_index');            // stable order in the supplied dataset
            $table->char('identity', 40)->unique('tabam_staging_rows_identity_unique'); // sha1 canonical source identity
            $table->string('source_url', 500)->nullable();   // verified detail URL only — never fabricated
            $table->string('source_page', 500)->nullable();  // listing page the card came from
            $table->unsignedInteger('position')->nullable(); // card position on that listing page
            $table->unsignedInteger('batch_no')->nullable(); // supplied batch grouping (10 per batch)
            $table->string('tab_code', 32)->nullable();       // TAB ԿՈԴ — audit only, never an identity
            $table->string('sku', 90)->nullable();            // verified manufacturer article (empty → held)
            $table->string('name_hy', 500)->nullable();
            $table->string('name_ru', 500)->nullable();
            $table->string('category_name', 190)->nullable();
            $table->string('brand_name', 190)->nullable();
            $table->unsignedBigInteger('category_hint_id')->nullable(); // hint only; validated, never trusted
            $table->unsignedBigInteger('brand_hint_id')->nullable();    // hint only; validated, never trusted
            $table->unsignedBigInteger('cost_minor')->nullable();  // TAB displayed discounted AMD price (no extra 10%)
            $table->unsignedBigInteger('price_minor')->nullable(); // cost × markup, before LUMEX rounding/promotions
            $table->unsignedBigInteger('list_minor')->nullable();  // TAB pre-discount list price
            $table->unsignedSmallInteger('markup_percent')->nullable();
            $table->string('color_hy', 190)->nullable();
            $table->string('color_ru', 190)->nullable();
            $table->string('parent_sku', 90)->nullable();          // suggested parent article (confirm at approval)
            $table->text('description_hy')->nullable();
            $table->text('description_ru')->nullable();
            $table->string('state', 16)->default('candidate');      // candidate | review | existing
            $table->string('reason', 190)->nullable();              // supplied review flags (pipe list)
            $table->json('conflict_flags')->nullable();             // collisions / gaps detected at stage time
            $table->json('db_check')->nullable();                   // live duplicate cross-check result
            $table->timestampsTz();

            $table->index('state', 'tabam_staging_rows_state_index');
            $table->index('sku', 'tabam_staging_rows_sku_index');
            $table->index('tab_code', 'tabam_staging_rows_tab_code_index');
            $table->index('batch_no', 'tabam_staging_rows_batch_no_index');
            $table->index('row_index', 'tabam_staging_rows_row_index_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tabam_staging_rows');
        Schema::dropIfExists('tabam_staging_pages');
    }
};
