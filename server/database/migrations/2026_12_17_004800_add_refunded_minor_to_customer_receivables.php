<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8.3.2 — customer refund accounting (§2).
 *
 * Adds the cumulative refunded high-water mark to customer receivables so a
 * refund reversal can never exceed what was actually recognized, and replays
 * stay idempotent. Additive only.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customer_receivables', function (Blueprint $table): void {
            $table->unsignedBigInteger('refunded_minor')->default(0)->after('allocated_minor');
        });

        // Restock execution tracking on resellable dispositions (never restock twice).
        Schema::table('return_dispositions', function (Blueprint $table): void {
            $table->timestamp('restocked_at')->nullable()->after('notes');
            $table->unsignedBigInteger('restocked_movement_id')->nullable()->after('restocked_at');
        });
    }

    public function down(): void
    {
        Schema::table('customer_receivables', function (Blueprint $table): void {
            $table->dropColumn('refunded_minor');
        });

        Schema::table('return_dispositions', function (Blueprint $table): void {
            $table->dropColumn(['restocked_at', 'restocked_movement_id']);
        });
    }
};
