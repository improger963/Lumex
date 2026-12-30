<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TAB.am source ingestion — additive columns on the existing import tables.
 *
 * The V3 §19 import architecture is reused, never forked: a TAB.am run is still
 * a ProductImport + its ProductImportRow set, applied through the same
 * ProcessProductImport / ProductImporter writer. These columns only carry the
 * extra provenance and review state a live-source import needs:
 *
 *   product_imports.source_kind  'file' (historical default) | 'tabam'
 *   product_imports.source_url   the category URL that was ingested
 *   product_imports.source_state per-source cursor + seen markers for resumable
 *                                batching (Next 10) and cross-run dedup
 *
 *   product_import_rows.source_ref   the stable TAB product URL / id
 *   product_import_rows.tab_code     TAB's parenthesized ԿՈԴ — kept for audit,
 *                                    NEVER used as the SKU
 *   product_import_rows.parent_sku   confirmed parent article for a variant row
 *   product_import_rows.review_state eligible | needs_review | skipped_match | unresolved
 *
 * No existing column is altered and no data is written — the defaults preserve
 * every previously-working file import byte-for-byte.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_imports', function (Blueprint $table): void {
            $table->string('source_kind', 16)->default('file')->after('kind'); // file | tabam
            $table->string('source_url', 500)->nullable()->after('source_kind');
            $table->json('source_state')->nullable()->after('stored_path');
        });

        Schema::table('product_import_rows', function (Blueprint $table): void {
            $table->string('source_ref', 500)->nullable()->after('sku');
            $table->string('tab_code', 64)->nullable()->after('source_ref');
            $table->string('parent_sku', 90)->nullable()->after('tab_code');
            $table->string('review_state', 24)->default('eligible')->after('status'); // eligible|needs_review|skipped_match|unresolved
        });
    }

    public function down(): void
    {
        Schema::table('product_import_rows', function (Blueprint $table): void {
            $table->dropColumn(['source_ref', 'tab_code', 'parent_sku', 'review_state']);
        });

        Schema::table('product_imports', function (Blueprint $table): void {
            $table->dropColumn(['source_kind', 'source_url', 'source_state']);
        });
    }
};
