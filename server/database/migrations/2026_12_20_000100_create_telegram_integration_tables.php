<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Telegram Business Notification Center schema.
 *
 * Four tables, all additive — the delivery ledger itself is NOT duplicated:
 * staff Telegram messages ride `outbox_messages` (channel `telegram`) exactly
 * like customer mail, so retries, the honest sent/failed statuses, resends and
 * the delivery-history screen are shared machinery. What lives here is the
 * integration's own state:
 *
 *  - `telegram_bindings` — one row per linked staff Telegram chat. `chat_id` is
 *    what the verified webhook reports, never a caller-supplied identity; a
 *    binding is a STATUS (active/revoked), not a deletion, so the audit trail
 *    of who was linked survives unlinking.
 *  - `telegram_binding_codes` — short-lived, single-use linking codes. Only the
 *    SHA-256 hash is stored: the plaintext code exists once (the response that
 *    issued it) and a database leak must not hand out usable credentials.
 *  - `telegram_templates` — hy/ru title + body per event type, the staff-side
 *    counterpart of `notification_templates`, keyed by the TelegramEventType
 *    value. Seeded from a committed JSON fixture; admin edits survive re-seeding.
 *  - `telegram_settings` — the single-row installation runtime state: kill
 *    switch, per-category defaults and the daily summary schedule override.
 *    The env credentials (LUMEX_TELEGRAM_ENABLED / TELEGRAM_BOT_TOKEN /
 *    TELEGRAM_WEBHOOK_SECRET) stay in config and are never mirrored here.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('telegram_bindings', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // Telegram's own chat identifier for the linked account. Unique on
            // purpose: one chat may serve exactly one staff account, so a
            // re-link takes the row over instead of forking deliveries.
            $t->string('chat_id', 64)->unique();

            // Display metadata reported by the verified webhook. Optional —
            // Telegram does not guarantee a public username — and never a
            // credential: the binding, not the name, decides deliveries.
            $t->string('username', 64)->nullable();
            $t->string('first_name', 120)->nullable();

            // Message language for this staff member: hy or ru.
            $t->string('locale', 5)->default('hy');

            // {orders: true, payments: true, …} — per-binding category switches,
            // the wire shape of TelegramCategory::allEnabled(). Nullable on
            // purpose: an absent map means "all on" (BUG-003).
            $t->json('categories')->nullable();

            // The daily summary rides the binding's own switch as well as the
            // installation-level one; both must be on.
            $t->boolean('summary_enabled')->default(true);

            $t->string('status', 12)->default('active'); // active|revoked
            $t->timestampTz('last_inbound_at')->nullable();
            $t->timestampTz('linked_at')->nullable();
            $t->timestampTz('revoked_at')->nullable();
            $t->timestampsTz();

            $t->index(['status', 'user_id'], 'telegram_bindings_status_user_idx');
            $t->index('last_inbound_at', 'telegram_bindings_inbound_idx');
        });

        Schema::create('telegram_binding_codes', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // sha256 of the plaintext code — the code itself is never stored.
            $t->string('code_hash', 64)->unique();

            $t->timestampTz('expires_at');
            $t->timestampTz('used_at')->nullable();
            // Consume attempts on an expired/wrong code, so a guessing loop
            // against one row is visible and bounded.
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->timestampsTz();

            $t->index(['user_id', 'expires_at'], 'telegram_binding_codes_user_idx');
        });

        Schema::create('telegram_templates', function (Blueprint $t): void {
            $t->id();
            // TelegramEventType value — the same key an outbox telegram row
            // carries as template_key.
            $t->string('key', 60)->unique();
            $t->string('category', 30);

            $t->json('title');
            $t->json('body');
            // The {{tokens}} a renderer may substitute — stored so an editor can
            // validate copy instead of silently blanking a variable.
            $t->json('variables');

            $t->unsignedInteger('version')->default(1);
            $t->string('updated_by', 160)->nullable();
            $t->foreignId('updated_by_id')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampsTz();
        });

        Schema::create('telegram_settings', function (Blueprint $t): void {
            $t->id();
            // Runtime kill switch, independent of the env master switch: an
            // operator can silence deliveries without redeploying, and the env
            // flag can stay on.
            $t->boolean('enabled')->default(true);

            // Installation-level per-category defaults ({orders: true, …}).
            // Nullable: an absent map means "all on" (BUG-003).
            $t->json('categories')->nullable();

            $t->boolean('summary_enabled')->default(true);
            // HH:mm override of the configured summary time; null = use env.
            $t->string('summary_time', 5)->nullable();

            $t->string('updated_by', 160)->nullable();
            $t->foreignId('updated_by_id')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('telegram_settings');
        Schema::dropIfExists('telegram_templates');
        Schema::dropIfExists('telegram_binding_codes');
        Schema::dropIfExists('telegram_bindings');
    }
};
