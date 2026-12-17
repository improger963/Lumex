<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8.2 Finance §04 — durable financial posting outbox.
 *
 * One row per domain-originated posting INTENT, written transactionally in the
 * SAME database transaction as the business change that caused it. This is what
 * makes a posting durable: even if the process dies right after commit, the
 * intent survives and is later resolved into an immutable journal entry by the
 * FinanceEngine. It never depends on a Reverb broadcast (§04).
 *
 * The unique (source_domain, source_event_id) key makes the intent itself
 * idempotent, mirroring the FinanceEngine posting receipt: a domain event that is
 * replayed can never enqueue a second posting for the same source event.
 *
 * Balances are never stored here — `journal_entry_id` only links the resolved
 * entry once the engine has accepted it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('financial_posting_jobs', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('source_domain', 32);        // App\Enums\JournalSourceDomain
            $table->string('source_event_id', 120);     // deterministic idempotency token
            $table->string('posting_type', 48);         // App\Enums\FinancialPostingType
            $table->string('source_record_type')->nullable();
            $table->string('source_record_id', 120)->nullable();
            $table->json('payload');                    // domain facts needed to build the lines
            $table->string('status', 16)->default('pending'); // PostingJobStatus (§04)
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->foreignId('journal_entry_id')->nullable()->constrained('financial_journal_entries')->nullOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('available_at');        // retry gate (backoff / due time)
            $table->timestampTz('processed_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['source_domain', 'source_event_id'], 'posting_job_source_unique');
            $table->index(['status', 'available_at'], 'posting_job_claim_index');
            $table->index(['posting_type'], 'posting_job_type_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_posting_jobs');
    }
};
