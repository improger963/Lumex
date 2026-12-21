<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Fix — `return_dispositions.restocked_movement_id` holds an inventory
 * movement reference, but `inventory_movements.id` is a UUID primary key
 * (§08: "keep the application-generated id, never an int").
 *
 * The column was created as `unsignedBigInteger` (migration 004800), so every
 * RMA restock tried to write a UUID into an integer column and MySQL rejected
 * it with 1366 — the whole restock transaction rolled back: the returned
 * units never went back into stock, the COGS reversal was never posted, and
 * the admin console reported a failure. The column is empty in practice
 * (the write never succeeded), so widening it to the movement's actual type
 * is data-safe and restores the documented behaviour.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('return_dispositions', function (Blueprint $table): void {
            $table->string('restocked_movement_id', 36)->nullable()->change();
        });
    }

    public function down(): void
    {
        // The reverse conversion is only possible while no UUID is stored.
        if (DB::table('return_dispositions')->whereNotNull('restocked_movement_id')->exists()) {
            return;
        }

        Schema::table('return_dispositions', function (Blueprint $table): void {
            $table->unsignedBigInteger('restocked_movement_id')->nullable()->change();
        });
    }
};