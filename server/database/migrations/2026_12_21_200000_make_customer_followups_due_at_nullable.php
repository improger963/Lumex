<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The CRM follow-up API treats the due date as optional — the request rules say
 * `nullable`, the browser transport types it `due_at?: string | null` and the
 * follow-up card files undated reminders. The column was created NOT NULL, so
 * filing an undated follow-up died with an integrity violation (HTTP 500)
 * instead of storing the row.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customer_followups', function (Blueprint $t): void {
            $t->timestampTz('due_at')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('customer_followups', function (Blueprint $t): void {
            $t->timestampTz('due_at')->nullable(false)->change();
        });
    }
};
