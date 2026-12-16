<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pricing §30 — bulk price management with a mandatory preview → confirm flow.
 *
 * A bulk operation is never applied implicitly: the preview pass computes
 * per-sellable previous → new prices (round-to-10-AMD rules included) and
 * persists them as operation items; confirmation applies exactly the previewed
 * set, skipping anything that changed since preview (price version moved,
 * sellable gone). `idempotency_key` makes confirm replays safe, and every
 * applied row also lands in `price_history` (§25) through the same action
 * layer as single price edits — no second write path.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('price_bulk_operations', function (Blueprint $table): void {
            $table->id();
            $table->string('reference', 40)->unique();      // BP-YYYYMM-#### via DocumentNumbers
            $table->string('mode', 24);                      // set_price|percent_adjust|fixed_adjust|round_up|round_down
            $table->string('scope_type', 24);                // sellables|category|brand|price_list
            $table->unsignedBigInteger('scope_id')->nullable();
            $table->foreignId('price_list_id')->nullable()->constrained('price_lists')->nullOnDelete();
            $table->decimal('operand_value', 14, 3)->nullable(); // percent / amount / target price (minor)
            $table->string('currency', 3)->default('AMD');
            $table->string('status', 16)->default('previewed'); // previewed|confirmed|processing|completed|failed|cancelled
            $table->unsignedInteger('preview_count')->default(0);
            $table->unsignedInteger('applied_count')->default(0);
            $table->unsignedInteger('skipped_count')->default(0);
            $table->unsignedInteger('failed_count')->default(0);
            $table->json('summary')->nullable();               // final report / top-level errors
            $table->string('idempotency_key')->nullable()->unique(); // confirm replay (§30/§33)
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->constrained('users')->restrictOnDelete();
            $table->timestampTz('previewed_at');
            $table->timestampTz('confirmed_at')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->timestampsTz();

            $table->index('status', 'price_bulk_operations_status_index');
        });

        Schema::create('price_bulk_operation_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('price_bulk_operation_id')->constrained('price_bulk_operations')->cascadeOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->bigInteger('previous_unit_price_minor')->nullable();
            $table->bigInteger('proposed_unit_price_minor');   // previewed result, rounded per §05
            $table->string('status', 12)->default('previewed'); // previewed|applied|skipped|failed
            $table->string('skip_reason')->nullable();          // e.g. price changed after preview
            $table->timestampsTz();

            $table->unique(
                ['price_bulk_operation_id', 'sellable_type', 'sellable_id'],
                'price_bulk_items_unique',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('price_bulk_operation_items');
        Schema::dropIfExists('price_bulk_operations');
    }
};
