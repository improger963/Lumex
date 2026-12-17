<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V7 Payments §05-§17 — the payment infrastructure foundation.
 *
 * Five core tables for the payment lifecycle: methods, intents, attempts,
 * transactions and webhook events. Money is integer minor units end-to-end
 * (bigInteger '*_minor'); every operation is idempotent, version-guarded and
 * auditable. Online providers (Idram, card) remain DISABLED until official
 * credentials arrive (§11/§55) — this migration creates the schema but does
 * not enable any provider.
 *
 * The `orders.payment_status` column is widened from 16 to 24 chars to support
 * the new states (§15): pending, authorized, partially_paid, expired.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Widen payment_status for V7 states (§15). Additive, non-destructive.
        Schema::table('orders', function (Blueprint $table): void {
            $table->string('payment_status', 24)->default('unpaid')->change();
        });

        // §08 — configurable payment methods with provider refs, eligibility and limits.
        Schema::create('payment_methods', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 40)->unique();
            $table->string('kind', 24);                    // cash|bank_transfer|online
            $table->string('provider', 40)->nullable();     // idram|telcell|arca|manual
            $table->json('name_hy');
            $table->json('name_ru');
            $table->json('instructions_hy')->nullable();
            $table->json('instructions_ru')->nullable();
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('display_order')->default(0);
            $table->json('currencies')->nullable();         // ['AMD']
            $table->bigInteger('min_amount_minor')->nullable();
            $table->bigInteger('max_amount_minor')->nullable();
            $table->json('compatible_delivery_methods')->nullable();
            $table->json('customer_eligibility')->nullable();
            $table->json('config_ref')->nullable();         // provider config pointer
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['is_active', 'display_order'], 'payment_methods_active_index');
        });

        // §09/§10 — durable payment intents and attempts (no external calls in txn).
        Schema::create('payment_intents', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->bigInteger('amount_minor');
            $table->bigInteger('collected_minor')->default(0);
            $table->bigInteger('refunded_minor')->default(0);
            $table->string('currency', 3)->default('AMD');
            $table->string('method_code', 40);
            $table->string('status', 16)->default('created'); // created|authorized|captured|failed|cancelled|expired
            $table->timestampTz('expires_at')->nullable();
            $table->string('idempotency_key', 120)->nullable();
            $table->json('bank_reference')->nullable();     // expected bank ref, private evidence
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['order_id', 'method_code'], 'payment_intents_order_method_unique');
            $table->index(['status', 'expires_at'], 'payment_intents_expiry_index');
        });

        // §10 — per-attempt tracking with provider ref, outcome and timestamps.
        Schema::create('payment_attempts', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('payment_intent_id')->constrained('payment_intents')->cascadeOnDelete();
            $table->string('provider_code', 40)->nullable();
            $table->string('provider_ref', 120)->nullable();
            $table->bigInteger('amount_minor');
            $table->string('status', 16)->default('pending'); // pending|authorized|captured|failed|cancelled
            $table->string('failure_reason_code', 40)->nullable();
            $table->timestampTz('authorized_at')->nullable();
            $table->timestampTz('captured_at')->nullable();
            $table->timestampTz('failed_at')->nullable();
            $table->json('provider_metadata')->nullable();
            $table->timestampsTz();

            $table->index(['payment_intent_id', 'status'], 'payment_attempts_intent_index');
            $table->index('provider_ref', 'payment_attempts_provider_ref_index');
        });

        // §14 — append-only ledger: every financial event, immutable.
        Schema::create('payment_transactions', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('payment_intent_id')->nullable()->constrained('payment_intents')->nullOnDelete();
            $table->foreignId('payment_attempt_id')->nullable()->constrained('payment_attempts')->nullOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_role', 16)->nullable();     // admin|customer|system
            $table->string('type', 24);                       // authorization|capture|cash_collection|bank_transfer_confirmation|refund|correction
            $table->bigInteger('amount_minor');
            $table->string('currency', 3)->default('AMD');
            $table->string('status', 16)->default('succeeded');
            $table->string('provider_ref', 120)->nullable();
            $table->string('idempotency_key', 120)->nullable()->unique();
            $table->json('metadata')->nullable();
            $table->timestampTz('created_at');

            $table->index(['order_id', 'type'], 'payment_transactions_order_type_index');
            $table->index('created_at', 'payment_transactions_created_index');
        });

        // §16 — webhook events: signature-verified, replay-safe, sanitized.
        Schema::create('payment_webhook_events', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('payment_intent_id')->nullable()->constrained('payment_intents')->nullOnDelete();
            $table->string('provider_code', 40);
            $table->string('event_id', 120)->unique();         // provider's event ID
            $table->string('event_type', 64);
            $table->json('payload')->nullable();               // sanitized body
            $table->string('signature_hash', 120)->nullable(); // HMAC verification
            $table->timestampTz('verified_at')->nullable();
            $table->timestampTz('processed_at')->nullable();
            $table->string('processing_status', 16)->default('pending'); // pending|processed|failed|ignored
            $table->string('error_code', 40)->nullable();
            $table->timestampsTz();

            $table->index(['provider_code', 'event_id'], 'payment_webhooks_provider_event_unique');
            $table->index('processing_status', 'payment_webhooks_status_index');
        });

        // §17 — reconciliation records for manual resolution of mismatches.
        Schema::create('payment_reconciliations', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->string('scope', 24);                       // expected_collected|duplicate|currency_mismatch
            $table->bigInteger('expected_minor')->nullable();
            $table->bigInteger('collected_minor')->nullable();
            $table->bigInteger('outstanding_minor')->nullable();
            $table->bigInteger('refunded_minor')->nullable();
            $table->string('status', 16)->default('open');     // open|resolved|ignored
            $table->foreignId('resolved_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('resolved_at')->nullable();
            $table->json('details')->nullable();
            $table->timestampsTz();

            $table->index(['order_id', 'status'], 'payment_recon_order_status_index');
        });

        // Private evidence uploads (bank transfer proofs, never public).
        Schema::create('payment_evidence', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('payment_intent_id')->constrained('payment_intents')->cascadeOnDelete();
            $table->foreignId('uploaded_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('file_disk', 16)->default('local');
            $table->string('file_path', 500);
            $table->string('mime_type', 64)->nullable();
            $table->json('notes')->nullable();
            $table->timestampTz('created_at');

            $table->index('payment_intent_id', 'payment_evidence_intent_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_evidence');
        Schema::dropIfExists('payment_reconciliations');
        Schema::dropIfExists('payment_webhook_events');
        Schema::dropIfExists('payment_transactions');
        Schema::dropIfExists('payment_attempts');
        Schema::dropIfExists('payment_intents');
        Schema::dropIfExists('payment_methods');

        // Revert widening — safe because V7 adds no data depending on the wider column.
        Schema::table('orders', function (Blueprint $table): void {
            $table->string('payment_status', 16)->default('unpaid')->change();
        });
    }
};
