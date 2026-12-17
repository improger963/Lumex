<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V7 Shipments §26-§31 — persistent shipments, lifecycle and tracking.
 *
 * Shipments are independent of order status (§27): a shipment can be created
 * without changing order.status, and delivery confirmation does NOT auto-confirm
 * payment (§30). Each shipment tracks quantities, carrier refs, estimated windows
 * and timestamps. InventoryEngine remains the only stock writer (§28); shipment
 * dispatch coordinates with existing fulfillment but never duplicates consumption.
 * Tracking events are append-only; no fictional events (§29). Failed delivery
 * reasons are explicit (§31); reschedule or return-to-warehouse, no auto-restock.
 */
return new class extends Migration
{
    public function up(): void
    {
        // §26 — shipment records with order, warehouse, method and lifecycle state.
        Schema::create('shipments', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('warehouse_id')->nullable()->constrained('warehouses')->nullOnDelete();
            $table->string('delivery_method_code', 40)->nullable();
            $table->string('shipment_number', 32)->unique();
            $table->string('status', 16)->default('pending'); // pending|preparing|ready|dispatched|in_transit|out_for_delivery|delivered|delivery_failed|returned|cancelled
            $table->string('carrier_code', 40)->nullable();
            $table->string('tracking_ref', 120)->nullable();
            $table->json('address_snapshot')->nullable();     // frozen delivery address at shipment time
            $table->timestampTz('estimated_min_date')->nullable();
            $table->timestampTz('estimated_max_date')->nullable();
            $table->timestampTz('dispatched_at')->nullable();
            $table->timestampTz('delivered_at')->nullable();
            $table->string('delivery_status_reason_code', 40)->nullable(); // failed delivery reason (§31)
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['order_id', 'status'], 'shipments_order_status_index');
            $table->index('created_at', 'shipments_created_index');
        });

        // §26 — shipment line items: ordered qty vs shipped qty, prevent over-shipment.
        Schema::create('shipment_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('shipment_id')->constrained('shipments')->cascadeOnDelete();
            $table->foreignId('order_item_id')->constrained('order_items')->cascadeOnDelete();
            $table->decimal('ordered_qty', 14, 3);
            $table->decimal('shipped_qty', 14, 3)->default('0.000');
            $table->timestampsTz();

            $table->unique(['shipment_id', 'order_item_id'], 'shipment_items_unique');
        });

        // §29 — tracking events: append-only history, carrier or manual source.
        Schema::create('shipment_tracking_events', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('shipment_id')->constrained('shipments')->cascadeOnDelete();
            $table->string('source', 16);                    // admin|carrier|system
            $table->string('status_code', 24);                // local status token
            $table->timestampTz('occurred_at');
            $table->string('location', 160)->nullable();      // verified carrier location only
            $table->json('description_hy')->nullable();
            $table->json('description_ru')->nullable();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['shipment_id', 'occurred_at'], 'shipment_tracking_event_index');
        });

        // §30 — delivery proof: private documents (signatures, photos), never public.
        Schema::create('delivery_proofs', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('shipment_id')->constrained('shipments')->cascadeOnDelete();
            $table->foreignId('uploaded_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('file_disk', 16)->default('local');
            $table->string('file_path', 500);
            $table->string('mime_type', 64)->nullable();
            $table->json('notes')->nullable();
            $table->timestampTz('created_at');

            $table->index('shipment_id', 'delivery_proofs_shipment_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('delivery_proofs');
        Schema::dropIfExists('shipment_tracking_events');
        Schema::dropIfExists('shipment_items');
        Schema::dropIfExists('shipments');
    }
};
