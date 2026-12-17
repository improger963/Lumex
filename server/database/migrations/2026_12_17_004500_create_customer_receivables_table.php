<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8.2 Finance §05 / §06 — customer receivables.
 *
 * One operational record per order that has had revenue recognised at the
 * transfer-of-control boundary. It carries EXACT integer minor-unit high-water
 * marks so partial fulfilment can recognise the increment and never double-count:
 * `recognized_minor` is the cumulative obligation, `allocated_minor` the cumulative
 * advance applied against it (outstanding = recognised − allocated), and
 * `advanced_minor` tracks money already received into the customer-advance
 * liability for this order. The component marks (merchandise / delivery / tax /
 * cogs) make the recognition deltas exact and reconcilable to the journal.
 *
 * It stores NO authoritative balance — the posted journal entries are the ledger.
 * These columns are an operational index that lets the integration layer decide the
 * next delta idempotently and expose settlement status.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_receivables', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->unique()->constrained('orders')->restrictOnDelete();
            $table->string('order_number', 64);
            $table->foreignId('customer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->char('currency', 3);

            // §04 recognition high-water marks (exact minor units).
            $table->unsignedBigInteger('recognized_minor')->default(0);   // cumulative AR obligation
            $table->unsignedBigInteger('merchandise_minor')->default(0);  // of which goods revenue
            $table->unsignedBigInteger('delivery_minor')->default(0);     // of which shipping revenue
            $table->unsignedBigInteger('tax_minor')->default(0);          // of which sales tax liability
            $table->unsignedBigInteger('cogs_minor')->default(0);         // cumulative COGS posted

            // §05 / §06 settlement.
            $table->unsignedBigInteger('advanced_minor')->default(0);     // money received into advance for this order
            $table->unsignedBigInteger('allocated_minor')->default(0);    // advance applied against the AR
            $table->string('status', 24)->default('open');               // App\Enums\ReceivableStatus
            $table->timestampTz('due_on')->nullable();                   // configured due date (never invented)
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['status'], 'receivable_status_index');
            $table->index(['customer_id'], 'receivable_customer_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_receivables');
    }
};
