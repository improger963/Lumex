<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stable event-recipient idempotency for the outbox (Telegram Business
 * Notification Center §6).
 *
 * A nullable UNIQUE column: customer email/SMS rows never set it (NULL does not
 * collide in MySQL), while telegram rows carry a deterministic
 * `{event}:{entity}:{chat}:{window}` key so a repeated sweep, a re-delivered
 * webhook or an overlapping scheduler run cannot schedule the same
 * notification twice. The insert path treats a unique violation as "already
 * scheduled" and skips — never as an error.
 *
 * Additive and reversible: down() drops the index and the column.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('outbox_messages', function (Blueprint $t): void {
            $t->string('idempotency_key', 120)->nullable()->unique();
        });
    }

    public function down(): void
    {
        Schema::table('outbox_messages', function (Blueprint $t): void {
            $t->dropUnique('outbox_messages_idempotency_key_unique');
            $t->dropColumn('idempotency_key');
        });
    }
};
