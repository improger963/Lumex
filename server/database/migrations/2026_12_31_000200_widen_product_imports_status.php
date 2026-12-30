<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Widen product_imports.status (additive, data-preserving).
 *
 * The TAB.am source pipeline parks runs in `awaiting_approval` (17 chars) and can
 * be `cancelled`; the original §19 column was sized varchar(16) for the four
 * historical file-import states. Every existing value still fits, no data is
 * rewritten and no index changes — the column is simply given room for the
 * durable states the queued source-import contract already documents.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_imports', function (Blueprint $table): void {
            $table->string('status', 24)->default('pending')->change();
        });
    }

    public function down(): void
    {
        Schema::table('product_imports', function (Blueprint $table): void {
            // Only revert when no widened state is present, so down() can never
            // truncate live data.
            $usesWide = \Illuminate\Support\Facades\DB::table('product_imports')
                ->whereRaw('CHAR_LENGTH(status) > 16')
                ->exists();
            if ($usesWide) {
                return;
            }
            $table->string('status', 16)->default('pending')->change();
        });
    }
};
