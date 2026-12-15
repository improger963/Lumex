<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inventory §12 / §13 — warehouse transfers and physical count sessions.
 *
 * Transfers move stock between two distinct warehouses through an explicit
 * lifecycle (draft → approved → dispatched → partially_received → received,
 * or cancelled before dispatch). In-transit quantity lives on the transfer
 * item (dispatched − received), NOT in any balance, so destination
 * availability never counts goods that have not physically arrived (§12).
 *
 * Count sessions snapshot expected quantities at creation; approved
 * discrepancies are applied exclusively through the adjustment engine — the
 * count tables themselves never mutate balances (§13).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('inventory_transfers', function (Blueprint $table): void {
            $table->id();
            $table->string('reference_number')->unique();        // TR-YYYYMMDD-#### derived, never invented stock
            $table->foreignId('from_warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->foreignId('to_warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->string('status', 24)->default('draft');      // App\Enums\TransferStatus
            $table->text('notes')->nullable();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('dispatched_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('received_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->timestampTz('dispatched_at')->nullable();
            $table->timestampTz('received_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->string('cancellation_reason')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index('status', 'inventory_transfers_status_index');
            $table->index('to_warehouse_id', 'inventory_transfers_to_index');
        });

        Schema::create('inventory_transfer_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('transfer_id')->constrained('inventory_transfers')->cascadeOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->decimal('requested_qty', 14, 3);
            $table->decimal('dispatched_qty', 14, 3)->default(0); // in-transit = dispatched − received (§12)
            $table->decimal('received_qty', 14, 3)->default(0);
            $table->timestampsTz();

            $table->index('transfer_id', 'inventory_transfer_items_transfer_index');
            $table->index(['sellable_type', 'sellable_id'], 'inventory_transfer_items_sellable_index');
        });

        Schema::create('inventory_counts', function (Blueprint $table): void {
            $table->id();
            $table->string('reference_number')->unique();        // IC-YYYYMMDD-####
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->string('scope', 16)->default('selected');    // full | selected (§13)
            $table->string('status', 24)->default('draft');      // App\Enums\CountStatus
            $table->string('name', 180)->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('counted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('submitted_to')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('submitted_at')->nullable();
            $table->timestampTz('approved_at')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['warehouse_id', 'status'], 'inventory_counts_warehouse_index');
        });

        Schema::create('inventory_count_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('inventory_count_id')->constrained('inventory_counts')->cascadeOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->decimal('expected_qty', 14, 3);               // snapshot at count time (§13)
            $table->decimal('counted_qty', 14, 3)->nullable();    // NULL until physically counted
            $table->decimal('difference_qty', 14, 3)->nullable(); // counted − expected
            $table->text('note')->nullable();
            $table->foreignId('adjustment_id')->nullable()->constrained('inventory_adjustments')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['inventory_count_id', 'sellable_type', 'sellable_id'], 'inventory_count_items_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('inventory_count_items');
        Schema::dropIfExists('inventory_counts');
        Schema::dropIfExists('inventory_transfer_items');
        Schema::dropIfExists('inventory_transfers');
    }
};
