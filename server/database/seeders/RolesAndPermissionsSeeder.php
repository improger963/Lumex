<?php

namespace Database\Seeders;

use App\Enums\Permission as PermissionEnum;
use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Idempotent bootstrap of the identity §07/§08 catalog.
 *
 * Runs every `db:seed` (and inside migrate --seed); safe to repeat because
 * every write goes through updateOrInsert on the natural keys. The seeder
 * NEVER creates users — the administrator is provisioned exclusively via
 * `php artisan lumex:admin:create` (identity §19).
 */
final class RolesAndPermissionsSeeder extends Seeder
{
    /**
     * Static role → permission mapping. Manager permissions come from
     * App\Enums\Permission::managerDefaults() so the server matrix and the
     * frontend PERMISSION_MATRIX stay aligned.
     *
     * @return array<string, array{label: string, description: string, permissions: list<string>|'*'}>
     */
    private function roleBlueprint(): array
    {
        return [
            'customer' => [
                'label' => 'Customer',
                'description' => 'Registered shopper; no staff capabilities.',
                'permissions' => [],
            ],
            'manager' => [
                'label' => 'Manager',
                'description' => 'Day-to-day operations: catalogue, orders, customers, chats.',
                'permissions' => PermissionEnum::managerDefaults(),
            ],
            'admin' => [
                'label' => 'Administrator',
                'description' => 'Full access, including RBAC and audit.',
                'permissions' => '*', // every permission in PermissionEnum::all()
            ],
        ];
    }

    public function run(): void
    {
        DB::transaction(function (): void {
            $this->seedPermissions();
            $this->seedRoles();
        });
    }

    private function seedPermissions(): void
    {
        $now = now();
        foreach (PermissionEnum::all() as $name) {
            $domain = $this->domainFor($name);
            DB::table('permissions')->updateOrInsert(
                ['name' => $name],
                [
                    'domain' => $domain,
                    'description' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ],
            );
        }
    }

    private function seedRoles(): void
    {
        $permissionIds = Permission::query()->pluck('id', 'name');
        $now = now();

        foreach ($this->roleBlueprint() as $slug => $blueprint) {
            DB::table('roles')->updateOrInsert(
                ['name' => $slug],
                [
                    'label' => $blueprint['label'],
                    'description' => $blueprint['description'],
                    'is_system' => true,
                    'is_active' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ],
            );

            $role = Role::query()->where('name', $slug)->firstOrFail();

            $names = $blueprint['permissions'] === '*'
                ? PermissionEnum::all()
                : $blueprint['permissions'];

            $ids = [];
            foreach ($names as $n) {
                if (isset($permissionIds[$n])) {
                    $ids[] = $permissionIds[$n];
                }
            }

            $role->permissions()->sync($ids);
        }
    }

    /**
     * Derives a domain tag from a `domain.capability` name so the admin UI
     * can group permissions without another config file.
     */
    private function domainFor(string $name): string
    {
        $parts = explode('.', $name);

        return count($parts) > 1 ? $parts[0] : 'core';
    }
}
