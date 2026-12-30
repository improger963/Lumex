<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TAB.am cross-run deduplication ledger.
 *
 * One row per source product URL ever inspected by the TAB.am ingestion, keyed
 * on the canonical `source_url`. It lets successive batches and separate import
 * runs skip items already handled without relying on the (mutable) catalog:
 *
 *   state = 'created'   the source became a LUMEX product/variant on approval
 *   state = 'match'     it was skipped because the SKU already exists in the catalog
 *   state = 'unresolved' it was held for review and MUST be surfaced again later
 *
 * The `unresolved` and skipped rows are deliberately preserved (never dropped),
 * so a partially-approved batch keeps its pending-review tail on the next run.
 * This is a read-model for the ingester only; it is never a catalog source of
 * truth and never exposes confidential cost/margin.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tabam_seen', function (Blueprint $table): void {
            $table->id();
            $table->string('source_url', 500)->unique('tabam_seen_source_url_unique');
            $table->string('source_ref', 500)->nullable();   // stable TAB product id / path
            $table->string('sku', 90)->nullable();           // manufacturer article if resolved
            $table->string('tab_code', 64)->nullable();       // TAB ԿՈԴ, audit only
            $table->string('state', 16)->default('unresolved'); // created|match|unresolved
            $table->foreignId('product_import_id')->nullable()
                ->constrained('product_imports')->nullOnDelete();
            $table->timestampsTz();

            $table->index('sku', 'tabam_seen_sku_index');
            $table->index('state', 'tabam_seen_state_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tabam_seen');
    }
};
