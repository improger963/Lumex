<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8 Finance §09 / §10 — Double-entry journal + durable posting references.
 *
 * financial_journal_entries is the balanced header (§09): every POSTED entry
 * carries equal debit and credit totals, a source-domain stamp, and an immutable
 * commercial identity once posted. financial_journal_lines is the append-only
 * debit/credit detail (positive amounts + a direction column, so sign never
 * drifts). financial_posting_references is the DB-backed idempotency ledger
 * (§10 / §60): the unique (source_domain, source_event_id) pair makes a repeated
 * source event impossible to post twice, decoupled from the entry row so future
 * multi-entry events stay covered.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('financial_journal_entries', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('journal_id')->constrained('financial_journals')->restrictOnDelete();
            $table->string('entry_number', 40)->unique();     // server-derived (DocumentNumbers)
            $table->string('description')->nullable();
            $table->string('currency', 3)->default('AMD');
            $table->timestampTz('posted_at');                 // business posting instant (UTC stored)
            $table->foreignId('financial_period_id')->nullable()->constrained('financial_periods')->restrictOnDelete();
            $table->string('source_domain', 32);              // App\Enums\JournalSourceDomain
            $table->string('source_record_type')->nullable(); // immutable source reference (§05)
            $table->string('source_record_id', 120)->nullable();
            $table->string('source_event_id', 120);           // idempotency token
            $table->bigInteger('total_debit_minor')->default(0);
            $table->bigInteger('total_credit_minor')->default(0);
            $table->string('status', 16)->default('posted');  // draft|posted|reversed (§09)
            $table->foreignId('reversal_of_entry_id')->nullable()->constrained('financial_journal_entries')->nullOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['source_domain', 'source_record_type'], 'journal_entries_source_index');
            $table->index(['financial_period_id', 'status'], 'journal_entries_period_index');
            $table->index('posted_at', 'journal_entries_posted_index');
        });

        Schema::create('financial_journal_lines', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('journal_entry_id')->constrained('financial_journal_entries')->cascadeOnDelete();
            $table->foreignId('account_id')->constrained('chart_of_accounts')->restrictOnDelete();
            $table->foreignId('financial_account_id')->nullable()->constrained('financial_accounts')->nullOnDelete();
            $table->string('direction', 8);                    // debit|credit (PostingDirection)
            $table->bigInteger('amount_minor');                // always positive; direction carries sign
            $table->string('currency', 3)->default('AMD');
            $table->string('memo')->nullable();
            $table->timestampTz('created_at');                 // append-only (§09)

            $table->index(['journal_entry_id'], 'journal_lines_entry_index');
            $table->index(['account_id', 'created_at'], 'journal_lines_account_index');
        });

        Schema::create('financial_posting_references', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('source_domain', 32);
            $table->string('source_event_id', 120);
            $table->foreignId('journal_entry_id')->constrained('financial_journal_entries')->cascadeOnDelete();
            $table->timestampTz('created_at');

            $table->unique(['source_domain', 'source_event_id'], 'posting_ref_source_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_posting_references');
        Schema::dropIfExists('financial_journal_lines');
        Schema::dropIfExists('financial_journal_entries');
    }
};
