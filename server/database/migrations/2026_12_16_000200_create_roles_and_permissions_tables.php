<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Centralized server-side RBAC (docs/backend/IDENTITY_AND_SECURITY.md).
 *
 * Three canonical roles seeded by RolesAndPermissionsSeeder (customer,
 * manager, admin) plus arbitrary custom roles. Permissions are dotted
 * capability strings mirroring client/src/lib/permissions.ts (single source
 * of truth for the frontend). Assignment is user → roles → permissions;
 * nothing else resolves them (App\Support\RbacResolver is the authoritative
 * server-side path).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('roles', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 64)->unique();          // machine key: admin/manager/customer
            $table->string('label', 128);                   // display (may be localized frontend-side)
            $table->text('description')->nullable();
            $table->boolean('is_system')->default(false);   // seeded roles cannot be deleted
            $table->boolean('is_active')->default(true);    // role activation / restriction
            $table->timestamps();

            $table->index('is_active', 'roles_is_active_index');
        });

        Schema::create('permissions', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 96)->unique();           // dashboard, orders, products.costPrice, ...
            $table->string('domain', 48);                   // grouping: catalog, orders, identity, ...
            $table->string('description')->nullable();
            $table->timestamps();

            $table->index('domain', 'permissions_domain_index');
        });

        Schema::create('role_permission', function (Blueprint $table): void {
            $table->foreignId('role_id')->constrained('roles')->cascadeOnDelete();
            $table->foreignId('permission_id')->constrained('permissions')->cascadeOnDelete();
            $table->primary(['role_id', 'permission_id']);
        });

        Schema::create('user_role', function (Blueprint $table): void {
            $table->foreignId('user_id')
                ->constrained('users')
                ->cascadeOnDelete();
            $table->foreignId('role_id')
                ->constrained('roles')
                ->cascadeOnDelete();
            $table->timestampTz('granted_at')->nullable();
            $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();

            $table->primary(['user_id', 'role_id']);
            $table->index('role_id', 'user_role_role_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_role');
        Schema::dropIfExists('role_permission');
        Schema::dropIfExists('permissions');
        Schema::dropIfExists('roles');
    }
};
