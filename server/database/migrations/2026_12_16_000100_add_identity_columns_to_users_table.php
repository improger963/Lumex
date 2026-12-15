<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Extends the framework `users` table with the identity columns LUMEX needs
 * for Backend V2 (authentication, account lifecycle, security history).
 *
 * The framework columns (name, email, password, email_verified_at,
 * remember_token, timestamps) are preserved untouched. Nothing destructive
 * happens here — every addition is nullable or has a safe default so the
 * migration is reversible on MySQL 8.4 InnoDB / utf8mb4.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            // Contact & profile
            $table->string('phone', 32)->nullable()->after('email');
            $table->string('locale', 5)->nullable()->after('phone'); // hy | ru

            // Account lifecycle (see App\Enums\AccountStatus)
            $table->string('status', 16)->default('active')->after('locale'); // active | suspended | archived
            $table->timestamp('blocked_at')->nullable()->after('status');
            $table->string('blocked_reason')->nullable()->after('blocked_at');

            // Security history (never exposed via public resources)
            $table->timestamp('last_login_at')->nullable()->after('password');
            $table->timestamp('password_changed_at')->nullable()->after('last_login_at');
            $table->boolean('must_change_password')->default(false)->after('password_changed_at');

            // Administrative annotations (only visible to staff with users permission)
            $table->text('admin_note')->nullable()->after('must_change_password');

            // Soft delete keeps historical business records (orders, audit) referential
            $table->softDeletesTz('deleted_at', 0);

            $table->index('status', 'users_status_index');
            $table->index('phone', 'users_phone_index');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->dropIndex('users_status_index');
            $table->dropIndex('users_phone_index');

            $table->dropColumn([
                'phone',
                'locale',
                'status',
                'blocked_at',
                'blocked_reason',
                'last_login_at',
                'password_changed_at',
                'must_change_password',
                'admin_note',
                'deleted_at',
            ]);
        });
    }
};
