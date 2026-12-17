<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V7 Refunds §38-§42 — refund obligations and allocations.
 *
 * A refund is an OBLIGATION, not settlement (§39). It records what must be
 * returned, but never proves money was actually sent back. Execution requires
 * explicit confirmation; provider refunds are separate from manual cash/bank.
 * Cumulative refunds cannot exceed eligible captured or collected funds (§38).
 * Refund allocations break down the refund by item/tax/delivery to preserve
 * deterministic remainder allocation and prevent over-refunding.
 */
return new class extends Migration
{
    public function up(): void
    {
        // §39 — refund obligations (requested → approved → pending_execution → succeeded/failed).
        Schema::create('refunds', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('payment_intent_id')->nullable()->constrained('payment_intents')->nullOnDelete();
            // return_request_id added in 003900 when return_requests exists
            $table->unsignedBigInteger('return_request_id')->nullable();
            $table->string('source', 24);                   // cancellation|customer_return|correction|overcollection|failed_delivery
            $table->bigInteger('amount_minor');
            $table->string('currency', 3)->default('AMD');
            $table->string('status', 24)->default('requested'); // requested|approved|pending_execution|processing|succeeded|failed|cancelled
            $table->string('idempotency_key', 120)->nullable()->unique();
            $table->foreignId('approved_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->foreignId('executed_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('executed_at')->nullable();
            $table->string('execution_method', 24)->nullable(); // provider|manual_cash|manual_bank
            $table->string('provider_ref', 120)->nullable();
            $table->json('details')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['order_id', 'status'], 'refunds_order_status_index');
            $table->index('created_at', 'refunds_created_index');
        });

        // §38 — item-level breakdown: unit price × returned qty + allocations.
        Schema::create('refund_allocations', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('refund_id')->constrained('refunds')->cascadeOnDelete();
            $table->foreignId('order_item_id')->constrained('order_items')->cascadeOnDelete();
            $table->decimal('quantity', 14, 3);
            $table->bigInteger('unit_base_minor');
            $table->bigInteger('unit_applied_minor');
            $table->bigInteger('line_discount_minor')->default(0);
            $table->bigInteger('cart_allocation_minor')->default(0);
            $table->bigInteger('tax_alloc_minor')->default(0);
            $table->bigInteger('line_total_minor');
            $table->json('snapshot')->nullable();            // immutable order item snapshot ref
            $table->timestampsTz();

            $table->index(['refund_id', 'order_item_id'], 'refund_allocations_refund_item_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('refund_allocations');
        Schema::dropIfExists('refunds');
    }
};
