<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V7 Returns §32-§43 — customer return requests, RMA, inspection and exchange.
 *
 * ReturnEngine owns eligibility, authorization, receipt, inspection, disposition
 * and completion (§32). Return policies are configurable, never hardcoded legal
 * rules (§33). RMA numbers are unique; approval alone neither restocks nor refunds
 * (§35). Receipt/inspection records employee, condition, damage and result (§36).
 * Dispositions: resellable stock is restocked via InventoryEngine CustomerReturn
 * at original cost_minor (§37); non-sellable is quarantined/disposed, never exposed
 * as available. Refund calculation uses immutable order snapshots (§38), not current
 * prices. Coupons are NOT restored (§42). Exchange foundation is explicit (§43).
 */
return new class extends Migration
{
    public function up(): void
    {
        // §34/§35 — return requests with RMA, status lifecycle and contact info.
        Schema::create('return_requests', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('guest_token', 64)->nullable();   // for guest returns
            $table->string('rma_number', 32)->unique();
            $table->string('status', 24)->default('pending_review'); // pending_review|approved|partially_approved|rejected|awaiting_receipt|received|under_inspection|refund_pending|completed|cancelled
            $table->string('return_type', 24);               // commercial|defective|damaged_delivery|incorrect_product|warranty
            $table->string('reason_code', 40);
            $table->text('description')->nullable();
            $table->string('resolution_requested', 24)->nullable(); // refund|exchange
            $table->string('contact_name', 160)->nullable();
            $table->string('contact_phone', 40)->nullable();
            $table->string('contact_email', 190)->nullable();
            $table->json('photos')->nullable();              // private file paths
            $table->foreignId('approved_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->string('rejection_reason_code', 40)->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['order_id', 'status'], 'return_requests_order_status_index');
            $table->index('created_at', 'return_requests_created_index');
        });

        // §34 — return line items: ordered qty vs requested qty vs approved qty.
        Schema::create('return_items', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->foreignId('order_item_id')->constrained('order_items')->cascadeOnDelete();
            $table->decimal('requested_qty', 14, 3);
            $table->decimal('approved_qty', 14, 3)->nullable();
            $table->decimal('received_qty', 14, 3)->nullable();
            $table->timestampsTz();

            $table->unique(['return_request_id', 'order_item_id'], 'return_items_unique');
        });

        // §36 — receipt: physical return arrival, employee, timestamp.
        Schema::create('return_receipts', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->foreignId('received_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('received_at');
            $table->json('items_snapshot')->nullable();      // frozen received quantities at receipt time
            $table->timestampsTz();
        });

        // §36 — inspection: condition, packaging, missing parts, damage, result.
        Schema::create('return_inspections', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->foreignId('inspected_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('inspected_at');
            $table->json('items_result');                    // per-item: condition, packaging, damage, missing, result
            $table->json('overall_notes')->nullable();
            $table->timestampsTz();
        });

        // §36 — disposition: resellable|damaged|defective|quarantine|supplier_return|disposal.
        Schema::create('return_dispositions', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->foreignId('return_item_id')->constrained('return_items')->cascadeOnDelete();
            $table->string('disposition_type', 24);
            $table->decimal('quantity', 14, 3);
            $table->foreignId('decided_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('decided_at');
            $table->json('notes')->nullable();
            $table->timestampsTz();

            $table->index(['return_request_id', 'return_item_id'], 'return_dispositions_request_item_index');
        });

        // §35 — immutable status history (separate from order_status_history).
        Schema::create('return_status_history', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->string('from_state', 24)->nullable();
            $table->string('to_state', 24);
            $table->string('reason_code', 40)->nullable();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_role', 16)->nullable();
            $table->json('metadata')->nullable();
            $table->timestampTz('created_at');

            $table->index(['return_request_id', 'created_at'], 'return_status_history_request_index');
        });

        // §43 — exchange foundation: original return ref + replacement order/qty.
        Schema::create('return_exchanges', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('return_request_id')->constrained('return_requests')->cascadeOnDelete();
            $table->foreignId('replacement_order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->unsignedBigInteger('replacement_product_id')->nullable();
            $table->unsignedBigInteger('replacement_variant_id')->nullable();
            $table->decimal('replacement_qty', 14, 3)->nullable();
            $table->bigInteger('price_difference_minor')->nullable(); // positive = customer pays, negative = refund owed
            $table->string('obligation_type', 24)->nullable();         // refund|additional_payment
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('return_exchanges');
        Schema::dropIfExists('return_status_history');
        Schema::dropIfExists('return_dispositions');
        Schema::dropIfExists('return_inspections');
        Schema::dropIfExists('return_receipts');
        Schema::dropIfExists('return_items');
        Schema::dropIfExists('return_requests');
    }
};
