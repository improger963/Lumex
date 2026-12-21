<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     *
     * V1 shipped the framework default "Test User"; V2 replaces it with the
     * RBAC catalog. User provisioning is done explicitly via
     * `php artisan lumex:admin:create` and the admin UI — never implicitly
     * by a seeder (identity §19).
     */
    public function run(): void
    {
        $this->call([
            RolesAndPermissionsSeeder::class,
            CatalogStructureSeeder::class,
            PricingConfigSeeder::class,
            ChartOfAccountsSeeder::class,
            ContentDefaultsSeeder::class,
            NotificationTemplatesSeeder::class,
            TelegramTemplatesSeeder::class,
            StoreSettingsSeeder::class,
            PaymentMethodsSeeder::class,
        ]);
    }
}
