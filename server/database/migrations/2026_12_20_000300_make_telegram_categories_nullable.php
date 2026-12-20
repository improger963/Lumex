<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * BUG-003 follow-up: the Telegram category maps are OPTIONAL.
 *
 * The create migration declared `categories` as a plain JSON column, which is
 * NOT NULL — but every reader (SettingsService::current(), the controller's
 * show(), TelegramBindingResource, allowsCategory()) treats an absent map as
 * "all categories on", and SettingsService::current() seeds the row with
 * null. The mismatch made the very first read of the integration screen fail
 * with a NOT NULL constraint violation — an HTTP 500 on an install that was
 * merely never configured.
 *
 * Additive and safe: both tables are new and empty-or-default at this point;
 * no existing value is altered, only the nullability is relaxed to match the
 * documented semantics.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('telegram_settings', function (Blueprint $t): void {
            $t->json('categories')->nullable()->change();
        });

        Schema::table('telegram_bindings', function (Blueprint $t): void {
            $t->json('categories')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Only safe when no row relies on the null map; restoring NOT NULL on a
        // column holding nulls would fail loudly rather than silently rewrite.
        Schema::table('telegram_settings', function (Blueprint $t): void {
            $t->json('categories')->change();
        });

        Schema::table('telegram_bindings', function (Blueprint $t): void {
            $t->json('categories')->change();
        });
    }
};
