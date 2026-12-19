<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Repair the normalized orphan `store_settings` table.
 *
 * `2026_12_19_010000_create_settings_and_engagement_tables.php` normalizes the
 * legacy orphan table additively (adds `group_key`, reuses the document columns)
 * but the orphan's `id` was a plain `bigint unsigned` primary key — not
 * AUTO_INCREMENT — so `StoreSetting::create()` (which omits `id`) fails with
 * "Field 'id' doesn't have a default value". This migration flips the column to
 * AUTO_INCREMENT when needed; tables created fresh by the settings migration
 * already carry it and are skipped. Additive only — no row is touched.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('store_settings')) {
            return;
        }

        // MySQL-only repair: the orphan table repair applies to the production
        // MySQL database. Test harnesses run on sqlite (:memory:) where fresh
        // tables already auto-increment, and information_schema does not exist
        // there — skip any non-mysql driver.
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        $column = DB::selectOne(
            'SELECT EXTRA FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            ['store_settings', 'id']
        );

        if ($column === null || str_contains((string) $column->EXTRA, 'auto_increment')) {
            return;
        }

        // Raw ALTER: Blueprint cannot express "make an existing PK auto-increment".
        DB::statement('ALTER TABLE `store_settings` MODIFY `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT');
    }

    public function down(): void
    {
        // Removing AUTO_INCREMENT from a populated primary key is destructive
        // and has no forward purpose; keep the repair one-way.
    }
};
