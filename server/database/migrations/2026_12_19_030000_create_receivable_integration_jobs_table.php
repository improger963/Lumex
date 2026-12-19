<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Audit F35 — the durable receivable integration outbox.
 *
 * Payment-capture bookkeeping against the customer advance pool used to run as a
 * blanket-caught inline call: a bookkeeping exception could silently diverge the
 * operational pool from the committed payment. This table persists the integration
 * INTENT inside the payment's own transaction (keyed on the immutable payment
 * transaction), so it commits atomically with the payment and is resolved after
 * commit with bounded retries and observable failures — the same transactional
 * outbox discipline as financial_posting_jobs (V8.2 §04), for operational
 * receivable bookkeeping instead of journal postings.
 *
 * Additive migration: no existing table or row is modified or removed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('receivable_integration_jobs', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('kind', 40);                       // payment_received
            $table->string('source_event_id', 160)->unique(); // deterministic idempotency token
            $table->json('payload');                          // domain facts needed to book
            $table->string('status', 16)->default('pending'); // PostingJobStatus semantics
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('available_at');              // retry gate (backoff / lease)
            $table->timestampTz('processed_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['status', 'available_at'], 'receivable_job_claim_index');
            $table->index(['kind'], 'receivable_job_kind_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('receivable_integration_jobs');
    }
};
