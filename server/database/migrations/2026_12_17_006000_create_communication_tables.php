<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Communication schema (V9 §3): live chat, notification center, outbox.
 *
 * Six tables back the surface the frontend has run on IndexedDB since
 * Workstream 8 (docs/DELIVERY.md, mockApiCommunication.ts). Nothing here
 * duplicates an existing subsystem: order state stays on `orders`, customer
 * identity stays on `users`, delivery of mail stays on Laravel's mailer — these
 * rows record the CONVERSATION, the SUBSCRIPTION and the RESULT.
 *
 *  - `chat_conversations` / `chat_messages` — one thread per visitor (or per
 *    signed-in customer), with the two unread counters the inbox UI sorts on.
 *    `order_id` makes §3's "order-related conversations" real: a thread can be
 *    attached to an order without the order owning the thread.
 *  - `notification_preferences` — per-recipient channel opt-ins. Five event
 *    groups × two channels is a fixed, rendered-only shape, so it lives in one
 *    JSON column rather than ten boolean columns (DATABASE_CONVENTIONS §18).
 *    Identity is (user_id, email, phone) because a guest must be resolvable by
 *    the contact they typed at checkout.
 *  - `notification_templates` — hy/ru subject + body per template key, keyed by
 *    `key` (not id) because that is the identifier code and admin UI both hold.
 *  - `in_app_notifications` — the bell. Titles/bodies are {hy,ru} objects so a
 *    notification read in a different locale still renders correctly.
 *  - `outbox_messages` — the delivery log AND the queue. `status` only becomes
 *    `sent` when a transport accepted the message, so the admin outbox can
 *    never report a delivery that did not happen (§3).
 *
 * Conversations, messages and notifications are addressed by `uuid`, not by the
 * numeric primary key, for two reasons: the client contract types every id as a
 * string, and a chat channel name must not be enumerable (§3 privacy).
 *
 * Additive only; down() drops exactly these tables in FK-safe order.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('chat_conversations', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            // A conversation starts anonymously; it links to a user when the
            // visitor is (or becomes) signed in, and never loses its history.
            $t->string('visitor_id', 64);
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();

            $t->string('visitor_name', 120);
            $t->string('visitor_contact', 160);
            // Lowercased copy for ownership lookups (order confirmations, CRM).
            $t->string('visitor_contact_lower', 160)->nullable();

            $t->string('status', 12)->default('open');
            $t->string('locale', 5)->default('hy');

            $t->foreignId('assigned_manager_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('assigned_manager_name', 160)->nullable();
            // Staff-only: never serialized to the visitor side of the API.
            $t->text('internal_notes')->nullable();

            $t->unsignedInteger('unread_by_admin')->default(0);
            $t->unsignedInteger('unread_by_visitor')->default(0);

            $t->string('last_message_preview', 200)->nullable();
            $t->timestampTz('last_message_at')->nullable();
            $t->timestampsTz();

            // Inbox list = status filter ordered by recency.
            $t->index(['status', 'last_message_at'], 'chat_conversations_status_last_idx');
            $t->index(['visitor_id', 'updated_at'], 'chat_conversations_visitor_idx');
            $t->index(['user_id', 'last_message_at'], 'chat_conversations_user_idx');
            $t->index('assigned_manager_id', 'chat_conversations_manager_idx');
            $t->index('order_id', 'chat_conversations_order_idx');
        });

        Schema::create('chat_messages', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->foreignId('conversation_id')->constrained('chat_conversations')->cascadeOnDelete();
            $t->string('sender_role', 12);
            $t->string('sender_name', 160);
            // Who actually sent it, when a staff member did: an audit anchor that
            // survives the staff account being deleted.
            $t->foreignId('sender_user_id')->nullable()->constrained('users')->nullOnDelete();

            $t->text('text');
            $t->timestampTz('created_at')->nullable();

            $t->index(['conversation_id', 'created_at'], 'chat_messages_conversation_idx');
        });

        Schema::create('notification_preferences', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->foreignId('user_id')->nullable()->constrained('users')->cascadeOnDelete();
            $t->string('email', 190)->nullable();
            $t->string('phone', 40)->nullable();
            // Digits-only phone so "+374 99 12 34 56" and "37499123456" resolve
            // to the same subscription (normalizePhoneDigits in the client).
            $t->string('phone_digits', 40)->nullable();

            // {orders:{email,sms}, payments:{…}, backInStock:{…}, callbacks:{…},
            //  security:{…}} — the exact wire shape, resolved on read.
            $t->json('channels');

            $t->timestampsTz();

            $t->unique('user_id', 'notification_preferences_user_unique');
            $t->index('email', 'notification_preferences_email_idx');
            $t->index('phone_digits', 'notification_preferences_phone_idx');
        });

        Schema::create('notification_templates', function (Blueprint $t): void {
            $t->id();
            $t->string('key', 60)->unique();
            $t->string('event_group', 30);

            $t->json('email_subject');
            $t->json('email_body');
            $t->json('sms_body');
            // Which {{tokens}} a renderer may substitute — stored so the editor
            // can validate a template instead of silently blanking a variable.
            $t->json('variables');

            $t->unsignedInteger('version')->default(1);
            $t->string('updated_by', 160)->nullable();
            $t->foreignId('updated_by_id')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampsTz();
        });

        Schema::create('in_app_notifications', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            // A notification is claimed by ANY of these three, exactly like the
            // client's matchesNotificationOwner(): signed-in user, same email,
            // or the same anonymous visitor bucket.
            $t->foreignId('user_id')->nullable()->constrained('users')->cascadeOnDelete();
            $t->string('recipient_email', 190)->nullable();
            $t->string('visitor_id', 64)->nullable();

            $t->string('type', 40);
            $t->json('title');
            $t->json('body');
            $t->string('link_url', 300);
            $t->string('related_entity_type', 30)->nullable();
            $t->string('related_entity_id', 64)->nullable();

            $t->boolean('read')->default(false);
            $t->timestampTz('read_at')->nullable();
            $t->timestampTz('created_at')->nullable();

            $t->index(['user_id', 'read'], 'in_app_notifications_user_read_idx');
            $t->index(['recipient_email', 'read'], 'in_app_notifications_email_read_idx');
            $t->index('visitor_id', 'in_app_notifications_visitor_idx');
        });

        Schema::create('outbox_messages', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->string('channel', 10);
            $t->string('recipient', 190);
            $t->string('recipient_norm', 190);
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();

            $t->string('template_key', 60);
            $t->string('locale', 5)->default('hy');
            $t->string('subject', 255)->nullable();
            $t->text('body');
            // Render inputs, kept so a resend re-renders against the CURRENT
            // template instead of replaying stale copy.
            $t->json('vars')->nullable();

            $t->string('status', 12)->default('queued');
            $t->text('error')->nullable();
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->unsignedInteger('resent_count')->default(0);
            $t->timestampTz('available_at')->nullable();
            $t->string('transport_message_id', 190)->nullable();

            $t->string('related_entity_type', 30)->nullable();
            $t->string('related_entity_id', 64)->nullable();

            $t->timestampTz('sent_at')->nullable();
            $t->timestampsTz();

            // Worker claim: due rows in queue order.
            $t->index(['status', 'available_at'], 'outbox_messages_status_due_idx');
            $t->index(['recipient_norm', 'created_at'], 'outbox_messages_recipient_idx');
            $t->index(['channel', 'status'], 'outbox_messages_channel_status_idx');
            $t->index('template_key', 'outbox_messages_template_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('outbox_messages');
        Schema::dropIfExists('in_app_notifications');
        Schema::dropIfExists('notification_templates');
        Schema::dropIfExists('notification_preferences');
        Schema::dropIfExists('chat_messages');
        Schema::dropIfExists('chat_conversations');
    }
};
