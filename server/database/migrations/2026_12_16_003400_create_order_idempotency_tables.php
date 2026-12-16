<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Order idempotency §16 — MySQL is the authority, Redis only assists.
 *
 * A placement is keyed by `(scope_key, idempotency_key)`: the scope binds the
 * actor + checkout so two different customers can reuse the same literal key,
 * while a unique index makes the guarantee durable. The FIRST writer claims the
 * row in `processing`; a concurrent duplicate blocks on the row and, once the
 * winner commits, replays the stored `order_id`. A reused key with a DIFFERENT
 * request fingerprint is a genuine conflict (`409 IDEMPOTENCY_CONFLICT`) rather
 * than a second order — repeated identical requests must never create a second
 * order, reservation or coupon usage.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_idempotency_records', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('scope_key', 96);          // actor:checkout (guest token or user id)
            $table->string('idempotency_key', 96);    // client-supplied key
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('request_fingerprint', 64); // sha256 of the canonical payload
            $table->string('status', 16)->default('processing'); // processing|completed|failed

            $table->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->json('response_snapshot')->nullable(); // replayable result
            $table->string('failure_code', 64)->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('expires_at')->nullable();  // GC for abandoned attempts
            $table->timestampsTz();

            $table->unique(['scope_key', 'idempotency_key'], 'order_idempotency_unique');
            $table->index('order_id', 'order_idempotency_order_index');
            $table->index(['status', 'expires_at'], 'order_idempotency_gc_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_idempotency_records');
    }
};
