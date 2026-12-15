<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Append-only security audit log (identity §16).
 *
 * Records authentication and account lifecycle events with the actor,
 * target, request id, timestamp and metadata. The App\Models\AuditLog model
 * refuses updates and deletions at the ORM level; the DB grants only INSERT
 * to the runtime user in production (documented in
 * docs/backend/IDENTITY_AND_SECURITY.md).
 *
 * Never store passwords, session cookies, CSRF tokens, password reset
 * tokens or any other authentication secret in the `metadata` column —
 * App\Support\LogRedactor enforces the same masking for log lines, but the
 * audit table is written explicitly by Actions so the constraint is on the
 * writer (see App\Listeners\RecordAuditEvent).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('audit_logs', function (Blueprint $table): void {
            $table->id();
            $table->timestampTz('occurred_at')->useCurrent();

            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_email', 190)->nullable(); // snapshot: actor may be deleted later
            $table->unsignedBigInteger('target_user_id')->nullable();
            $table->string('target_type', 64)->nullable();
            $table->string('target_id', 64)->nullable();

            $table->string('event', 64);
            $table->string('request_id', 36)->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 512)->nullable();
            $table->json('metadata')->nullable();

            $table->index('event', 'audit_logs_event_index');
            $table->index('actor_id', 'audit_logs_actor_index');
            $table->index('target_user_id', 'audit_logs_target_user_index');
            $table->index('occurred_at', 'audit_logs_occurred_at_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
    }
};
