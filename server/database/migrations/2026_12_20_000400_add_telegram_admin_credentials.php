<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Telegram Dynamic Admin Configuration — encrypted credential storage.
 *
 * Additive-only: an administrator can now configure the whole integration
 * from the admin panel, so the bot credentials move from "env only" to a
 * database-managed installation state. Every secret column below is an
 * ENCRYPTED blob (Laravel Crypt / APP_KEY) — plaintext tokens are never
 * stored, never returned and never logged.
 *
 *  - `telegram_settings` gains the bot identity (id/username/name as reported
 *    by getMe), the encrypted token + webhook secret, the webhook registration
 *    posture (status/url/last error/verified time), the credential validation
 *    state and `credentials_source` — the resolver's precedence marker:
 *      null        → legacy install: env credentials govern (backward compat)
 *      'database'  → admin-managed credentials govern
 *      'none'      → explicitly disconnected: env fallback is LOCKED OUT, so a
 *                    leftover TELEGRAM_BOT_TOKEN can never reactivate it.
 *  - `telegram_bindings.bot_id` records WHICH bot a chat was linked through,
 *    so a queued message can never be delivered by a replacement bot to a
 *    stale binding.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('telegram_settings', function (Blueprint $t): void {
            // Bot identity as reported by the real getMe() — never typed by hand.
            $t->unsignedBigInteger('bot_id')->nullable();
            $t->string('bot_username', 64)->nullable();
            $t->string('bot_name', 120)->nullable();

            // Encrypted at rest (Crypt::encryptString). Nullable: an env-only
            // install keeps zero secret material in the database.
            $t->text('bot_token_cipher')->nullable();
            $t->text('webhook_secret_cipher')->nullable();

            // Webhook registration posture — honest states only.
            $t->string('webhook_url', 255)->nullable();
            $t->string('webhook_status', 24)->nullable(); // none|awaiting_url|registered|failed
            $t->string('webhook_last_error', 500)->nullable(); // sanitized, never a token
            $t->timestampTz('webhook_verified_at')->nullable();

            // Credential validation posture (getMe round trip).
            $t->string('validation_status', 16)->nullable(); // unvalidated|valid|invalid
            $t->string('last_validation_error', 500)->nullable();
            $t->timestampTz('validated_at')->nullable();

            // Resolver precedence: null=env legacy, 'database'=admin-managed,
            // 'none'=disconnected (env fallback locked out).
            $t->string('credentials_source', 16)->nullable();
            $t->timestampTz('credentials_set_at')->nullable();
        });

        Schema::table('telegram_bindings', function (Blueprint $t): void {
            // The bot this chat was verified through. A binding linked to an
            // older bot identity is stale and must never receive deliveries
            // from a replacement bot.
            $t->unsignedBigInteger('bot_id')->nullable();
            $t->index('bot_id', 'telegram_bindings_bot_idx');
        });
    }

    public function down(): void
    {
        Schema::table('telegram_bindings', function (Blueprint $t): void {
            $t->dropIndex('telegram_bindings_bot_idx');
            $t->dropColumn('bot_id');
        });

        Schema::table('telegram_settings', function (Blueprint $t): void {
            $t->dropColumn([
                'bot_id', 'bot_username', 'bot_name',
                'bot_token_cipher', 'webhook_secret_cipher',
                'webhook_url', 'webhook_status', 'webhook_last_error', 'webhook_verified_at',
                'validation_status', 'last_validation_error', 'validated_at',
                'credentials_source', 'credentials_set_at',
            ]);
        });
    }
};
