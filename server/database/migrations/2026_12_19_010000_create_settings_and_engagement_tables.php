<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Real-backend parity tranche — the last storefront/admin surfaces that had no
 * server counterpart at all.
 *
 * Every table here backs a feature the React client already ships UI for, so the
 * schema mirrors the shapes in client/src/services/types.ts instead of inventing
 * a new domain model:
 *
 *   store_settings              StoreSettings + FinanceSettings (admin settings screens)
 *   product_reviews             ProductReview / CreateReviewPayload (PDP + moderation)
 *   callback_requests           CallbackRequest (contact form "call me back")
 *   newsletter_subscribers      newsletter opt-in (footer + home below-fold)
 *   back_in_stock_subscriptions PDP "notify me when available"
 *
 * `store_settings` needs special handling: the development database already
 * carries an orphan table of that name (no migration, no code reference, zero
 * rows) left behind by an earlier iteration. Recreating or dropping it would be
 * a destructive change to a live database, so the migration normalizes it
 * additively — the missing group key is added, the document columns are reused
 * untouched, and nothing is dropped when the table already exists.
 */
return new class extends Migration
{
    private bool $createdStoreSettings = false;

    public function up(): void
    {
        $this->upStoreSettings();

        Schema::create('product_reviews', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->unsignedTinyInteger('rating');
            $t->string('title', 150)->nullable();
            $t->text('comment');
            // A review is only customer-visible once staff approve it, matching
            // ProductReviewStatus in the client ('pending' | 'approved' | 'hidden').
            $t->enum('status', ['pending', 'approved', 'hidden'])->default('pending');
            // Derived at creation from real, non-cancelled orders. Never editable.
            $t->boolean('verified_purchase')->default(false);
            $t->foreignId('moderated_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampTz('moderated_at')->nullable();
            $t->timestampsTz();
            // One review per customer per product — the client's REVIEW_EXISTS 409.
            $t->unique(['product_id', 'user_id'], 'product_reviews_product_user_unique');
            $t->index(['product_id', 'status', 'created_at'], 'product_reviews_product_status_idx');
            $t->index(['status', 'created_at'], 'product_reviews_queue_idx');
        });

        Schema::create('callback_requests', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('name', 120);
            $t->string('phone', 32);
            $t->string('topic', 120)->nullable();
            $t->text('message')->nullable();
            // Set when a signed-in customer asks for a call so the queue can link
            // the request to the CRM without matching on a phone string.
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            // CallbackRequest.status in the client is exactly these two values; the
            // admin queue counts the open ones and flips them to 'handled'.
            $t->enum('status', ['pending', 'handled'])->default('pending');
            $t->foreignId('handled_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampTz('handled_at')->nullable();
            $t->timestampsTz();
            $t->index(['status', 'created_at'], 'callback_requests_queue_idx');
        });

        Schema::create('newsletter_subscribers', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('email', 190)->unique();
            // The language the shopper opted in on — campaign copy is written back
            // in it, and it is the only locale proof the row carries.
            $t->string('locale', 5);
            $t->timestampTz('subscribed_at');
            $t->timestampsTz();
        });

        Schema::create('back_in_stock_subscriptions', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $t->string('email', 190);
            $t->string('phone', 32)->nullable();
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            // Null until staff (or a future stock listener) actually notifies.
            $t->timestampTz('notified_at')->nullable();
            $t->timestampsTz();
            $t->unique(['product_id', 'email'], 'back_in_stock_product_email_unique');
            $t->index(['notified_at', 'created_at'], 'back_in_stock_pending_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('back_in_stock_subscriptions');
        Schema::dropIfExists('newsletter_subscribers');
        Schema::dropIfExists('callback_requests');
        Schema::dropIfExists('product_reviews');

        // Only remove what this migration created: the orphan pre-existing table
        // must survive a rollback exactly as it survived the upgrade.
        if ($this->createdStoreSettings) {
            Schema::dropIfExists('store_settings');
        } elseif (Schema::hasTable('store_settings') && Schema::hasColumn('store_settings', 'group_key')) {
            Schema::table('store_settings', function (Blueprint $t): void {
                $t->dropUnique('store_settings_group_key_unique');
                $t->dropColumn('group_key');
            });
        }
    }

    private function upStoreSettings(): void
    {
        if (! Schema::hasTable('store_settings')) {
            Schema::create('store_settings', function (Blueprint $t): void {
                $t->id();
                $t->string('group_key', 64)->unique();
                $t->json('data');
                $t->unsignedInteger('version')->default(1);
                $t->timestampTz('created_at')->nullable();
                $t->timestampTz('updated_at')->nullable();
            });

            $this->createdStoreSettings = true;

            return;
        }

        if (Schema::hasColumn('store_settings', 'group_key')) {
            return;
        }

        Schema::table('store_settings', function (Blueprint $t): void {
            $t->string('group_key', 64)->nullable()->after('id');
        });

        // The orphan table is a single-document store keyed by id; the code reads
        // it by group. Backfill id=1 as the settings document so an existing row
        // is never orphaned a second time.
        DB::table('store_settings')->whereNull('group_key')
            ->orderBy('id')
            ->limit(1)
            ->update(['group_key' => 'store']);

        Schema::table('store_settings', function (Blueprint $t): void {
            $t->unique('group_key');
        });
    }
};
