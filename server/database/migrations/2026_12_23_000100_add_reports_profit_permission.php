<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Phase 04 §1 — introduce the narrowly scoped `reports.profit` capability.
 *
 * The Phase 03 sales report rides the `orders` capability, which every
 * manager holds; the confidential acquisition-cost / gross-profit / margin
 * blocks must NOT ride with it. This migration inserts the permission row and
 * grants it to the `admin` role ONLY (the enum keeps it out of
 * managerDefaults(), so managers never receive it). Data-only and additive —
 * no business table is touched.
 */
return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        DB::table('permissions')->updateOrInsert(
            ['name' => 'reports.profit'],
            [
                'domain' => 'reports',
                'description' => 'Confidential cost/profit/margin visibility in the sales report',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        );

        $permissionId = DB::table('permissions')->where('name', 'reports.profit')->value('id');
        $adminRoleId = DB::table('roles')->where('name', 'admin')->value('id');

        if ($permissionId !== null && $adminRoleId !== null) {
            DB::table('role_permission')->insertOrIgnore([
                'role_id' => $adminRoleId,
                'permission_id' => $permissionId,
            ]);
        }
    }

    public function down(): void
    {
        $permissionId = DB::table('permissions')->where('name', 'reports.profit')->value('id');

        if ($permissionId !== null) {
            DB::table('role_permission')->where('permission_id', $permissionId)->delete();
            DB::table('permissions')->where('id', $permissionId)->delete();
        }
    }
};