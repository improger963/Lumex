<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Visual Price Label Designer §12 — reusable price-label templates.
 *
 * One row is a design an operator builds once and stamps onto many products:
 * the physical geometry (millimetres, never pixels), the editable canvas
 * settings and the ordered element definitions with their styles and visibility
 * conditions. Element rows store *dynamic field references* (product.name,
 * pricing.effectivePrice, …) rather than frozen prices — the real money is
 * resolved through PricingEngine again at print time (§6), so a template can
 * never bake a stale price into the reusable record.
 *
 * Additive only: nothing existing is altered. `version` is the optimistic-lock
 * token (RecordsCatalogMutation convention) and `schema_version` lets the
 * designer migrate a stored layout forward without touching the row shape.
 * `is_default` picks the template offered first in the print flow; a partial
 * unique index is unnecessary because the service clears the flag before setting
 * a new default inside the same transaction.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('price_label_templates', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 160);
            $table->unsignedInteger('width_mm');
            $table->unsignedInteger('height_mm');
            $table->string('orientation', 12)->default('portrait'); // portrait | landscape
            $table->json('layout');                                  // canvas: background, border, radius, margins
            $table->json('elements');                                 // ordered element definitions + styles + conditions
            $table->json('print_preferences')->nullable();            // default paper/thermal settings
            $table->boolean('is_default')->default(false);
            $table->unsignedInteger('schema_version')->default(1);
            $table->unsignedInteger('version')->default(1);           // optimistic-lock token
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index('is_default', 'price_label_templates_is_default_index');
            $table->index('name', 'price_label_templates_name_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('price_label_templates');
    }
};
