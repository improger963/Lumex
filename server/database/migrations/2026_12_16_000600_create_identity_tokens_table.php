<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Token store shared by email verification and password recovery.
 *
 * The framework `password_reset_tokens` table only stores rows keyed by
 * email; LUMEX also needs to look a reset up by token alone (the SPA does
 * not know the email on the reset screen). Rather than mutate the framework
 * table, V2 introduces a purpose-built tokens table used by:
 *
 *   - App\Actions\RequestPasswordReset / ResetPassword
 *   - App\Actions\RequestEmailVerification / VerifyEmail
 *
 * Rows are single-use, hashed at rest (SHA-256) and expire after
 * `lumex.auth.tokens.*` minutes. Raw tokens never reach the DB or the logs
 * (App\Support\LogRedactor already masks password/token/secret keys).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('identity_tokens', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('purpose', 32);            // password_reset | email_verification
            $table->string('token_hash', 64)->unique(); // sha256 hex
            $table->timestampTz('expires_at');
            $table->timestampTz('consumed_at')->nullable();
            $table->string('request_id', 36)->nullable();
            $table->timestampTz('created_at')->nullable();

            $table->index(['user_id', 'purpose'], 'identity_tokens_user_purpose_index');
            $table->index('expires_at', 'identity_tokens_expires_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('identity_tokens');
    }
};
