<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Persistent metadata for authenticated sessions (identity §6, §15).
 *
 * Laravel's own session store lives in Redis; this table records only the
 * descriptive metadata required by `GET /api/v1/auth/sessions` and by the
 * "logout from all devices" flow. It never stores the session payload,
 * the cookie value or any authentication secret — only the session id
 * (rotated on login by Laravel), a user id and coarse device context.
 *
 * Revoking a row also destroys the underlying Redis session id
 * (App\Actions\LogoutAllDevices, App\Actions\RevokeSession).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('user_sessions', function (Blueprint $table): void {
            $table->string('id', 120)->primary();       // Laravel session id (post-rotation)
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();

            $table->timestampTz('created_at')->nullable();
            $table->timestampTz('last_used_at')->nullable();
            $table->timestampTz('expires_at')->nullable();

            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->string('device_label', 160)->nullable(); // best-effort descriptive label

            $table->index(['user_id', 'expires_at'], 'user_sessions_user_expiry_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_sessions');
    }
};
