<?php

namespace Database\Seeders;

use App\Services\Settings\StoreSettingsService;
use Illuminate\Database\Seeder;

/**
 * Provisions the store settings document (real-backend parity tranche).
 *
 * The screen's entire editable state lives in one `store_settings` row, so a fresh
 * database has to be able to answer `GET /settings` before anybody has typed anything.
 * This seeder deliberately does not own a copy of the defaults: it calls the same
 * service the endpoints call, and StoreSettingsService::document() creates the row from
 * `data/store_settings_defaults.json` only when it is missing. Re-running it can never
 * clobber an operator's saved document, and there is exactly one definition of what the
 * store ships with (§6).
 */
final class StoreSettingsSeeder extends Seeder
{
    public function run(): void
    {
        app(StoreSettingsService::class)->document();
    }
}
