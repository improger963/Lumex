<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TAB.am staging enrichment + reconciliation progress (additive only).
 *
 * detail_url/image_url/enrich_* columns let the queued reconciliation walk persist
 * REAL resolved values (listing-card links matched by identity evidence) and the
 * detail-page enrichment progress — never fabricated data: a row keeps NULL until a
 * verified value is fetched, and enrich_error records the exact failure reason when
 * the supplier is unreachable.
 *
 * tabam_reconcile_progress is a single durable row (id=1) so pause/cancel/resume and
 * the UI progress readout survive worker restarts without a competing source of truth.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tabam_staging_rows', function (Blueprint $table): void {
            $table->string('image_url', 500)->nullable()->after('source_url');   // first verified detail gallery image
            $table->timestampTz('enriched_at')->nullable()->after('image_url'); // detail-page enrichment completed
            $table->string('enrich_error', 190)->nullable()->after('enriched_at'); // exact last fetch failure reason
        });

        Schema::create('tabam_reconcile_progress', function (Blueprint $table): void {
            $table->tinyInteger('id')->primary();            // always 1 — one durable pipeline state
            $table->json('state');                            // running flags, counters, last error, cursors
            $table->timestampTz('updated_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tabam_reconcile_progress');
        Schema::table('tabam_staging_rows', function (Blueprint $table): void {
            $table->dropColumn(['image_url', 'enriched_at', 'enrich_error']);
        });
    }
};
