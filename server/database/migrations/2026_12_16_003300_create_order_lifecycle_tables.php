<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Order lifecycle §22 / §23 / §26 / §28 / §34.
 *
 * - `order_status_history` is append-only (§22): no `updated_at`, never mutated.
 *   `kind` distinguishes status / payment / fulfillment / delivery / note entries
 *   so the four dimensions each keep their own timeline; `internal` rows are
 *   never returned to the customer. `request_id` + actor identity mirror the
 *   audit conventions.
 * - `order_inventory_allocations` (§23/§24) are the join between an order line and
 *   an InventoryEngine reservation. InventoryEngine stays the ONLY stock writer;
 *   these rows track the reservation lifecycle (reserved → consumed/released) and
 *   guarantee we never consume or release the same hold twice.
 * - `order_cancellations` (§26) record the authorized decision + whether stock and
 *   coupon were restored; refunds are an obligation placeholder for V7, never a
 *   fabricated transaction.
 * - `order_notes` (§27/§33) separate internal-only from customer-visible text.
 * - `order_documents` (§34) point at generated files in PRIVATE disk; a summary
 *   is explicitly NOT a fiscal invoice.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_status_history', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->string('kind', 16)->default('status'); // status|payment|fulfillment|delivery|note|promise
            $table->string('dimension', 20)->nullable();     // which state dimension moved
            $table->string('from_state', 32)->nullable();
            $table->string('to_state', 32)->nullable();
            $table->string('reason_code', 64)->nullable();
            $table->text('note')->nullable();
            $table->boolean('internal')->default(false);      // admin-only visibility
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_role', 16)->nullable();      // admin|manager|customer|system
            $table->string('request_id', 64)->nullable();
            $table->json('metadata')->nullable();
            $table->timestampTz('created_at');

            $table->index(['order_id', 'kind', 'created_at'], 'order_history_order_index');
        });

        Schema::create('order_inventory_allocations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('order_item_id')->constrained('order_items')->cascadeOnDelete();
            $table->unsignedBigInteger('inventory_reservation_id')->nullable();
            $table->string('reservation_uuid', 36)->nullable();
            $table->foreignId('warehouse_id')->nullable()->constrained('warehouses')->nullOnDelete();
            $table->string('sellable_type', 16);
            $table->unsignedBigInteger('sellable_id');
            $table->decimal('quantity', 14, 3);               // held/consumed amount
            $table->string('status', 16)->default('reserved'); // reserved|consumed|released|expired
            $table->timestampTz('expires_at')->nullable();
            $table->timestampTz('consumed_at')->nullable();
            $table->timestampTz('released_at')->nullable();
            $table->string('release_reason', 64)->nullable();
            $table->timestampsTz();

            $table->index('order_id', 'order_alloc_order_index');
            $table->index(['status', 'expires_at'], 'order_alloc_expiry_index');
            $table->index('inventory_reservation_id', 'order_alloc_res_index');
        });

        Schema::create('order_cancellations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->unique()->constrained('orders')->cascadeOnDelete();
            $table->string('reason_code', 64);
            $table->text('reason_note')->nullable();
            $table->string('cancelled_by_type', 16);           // customer|admin|manager|system
            $table->foreignId('cancelled_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('restocked')->default(false);       // reservations released, not double-restored
            $table->boolean('physical_already_issued')->default(false); // §26: fulfilled → return workflow
            $table->boolean('coupon_released')->default(false);
            $table->json('refund_obligation')->nullable();      // V7 boundary, never a fake refund
            $table->timestampTz('cancelled_at');
            $table->timestampsTz();
        });

        Schema::create('order_notes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('author_role', 16)->nullable();
            $table->string('visibility', 16)->default('internal'); // internal|customer
            $table->text('body');
            $table->timestampsTz();

            $table->index(['order_id', 'visibility'], 'order_notes_order_index');
        });

        Schema::create('order_documents', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->string('kind', 24);                         // confirmation|summary|packing|picklist
            $table->string('disk', 16)->default('local');
            $table->string('storage_path', 500);
            $table->string('file_name', 200);
            $table->string('mime_type', 80)->default('application/pdf');
            $table->unsignedBigInteger('size_bytes')->nullable();
            $table->string('checksum', 64)->nullable();
            $table->string('visibility', 16)->default('private'); // private|customer
            $table->boolean('fiscal_invoice')->default(false);    // never true in V6 (§34)
            $table->foreignId('generated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('generated_at');
            $table->timestampsTz();

            $table->index(['order_id', 'kind'], 'order_documents_order_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_documents');
        Schema::dropIfExists('order_notes');
        Schema::dropIfExists('order_cancellations');
        Schema::dropIfExists('order_inventory_allocations');
        Schema::dropIfExists('order_status_history');
    }
};
