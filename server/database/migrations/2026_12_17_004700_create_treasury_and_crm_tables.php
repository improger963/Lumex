<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8.3 §2–§4 — treasury essentials (categories, movements, transfers) and CRM
 * (notes, tags, follow-ups) additive schema. No destructive operations; the
 * customer_profiles extension uses ALTER + nullable columns.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ── §2 Expense/income categories (mapped to chart-of-accounts leaves) ─────
        Schema::create('financial_categories', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('code', 40)->unique();
            $t->enum('kind', ['income', 'expense']);
            $t->string('name_en', 120);
            $t->string('name_hy', 120)->nullable();
            $t->string('name_ru', 120)->nullable();
            $t->foreignId('ledger_account_id')->nullable()->constrained('chart_of_accounts')->nullOnDelete();
            $t->boolean('is_system')->default(false);
            $t->boolean('is_active')->default(true);
            $t->unsignedInteger('sort_order')->default(0);
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
            $t->index(['kind', 'is_active'], 'financial_categories_kind_active_idx');
        });

        // ── §2 Income/expense records (single-entry movement against a settlement account) ─
        Schema::create('financial_movements', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('movement_number', 40)->unique();
            $t->enum('direction', ['income', 'expense']);
            $t->foreignId('category_id')->nullable()->constrained('financial_categories')->nullOnDelete();
            $t->foreignId('financial_account_id')->constrained('financial_accounts')->restrictOnDelete();
            $t->unsignedBigInteger('amount_minor');
            $t->string('currency', 3)->default('AMD');
            $t->date('occurred_at');
            $t->string('counterparty', 180)->nullable();
            $t->text('notes')->nullable();
            $t->string('attachment_ref', 500)->nullable();
            $t->enum('status', ['recorded', 'voided'])->default('recorded');
            $t->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampTz('voided_at')->nullable();
            $t->string('idempotency_key', 255)->nullable()->unique();
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
            $t->index(['direction', 'occurred_at'], 'financial_movements_dir_date_idx');
            $t->index(['category_id', 'status'], 'financial_movements_cat_status_idx');
        });

        // ── §2 Internal transfers between settlement accounts ───────────────────────
        Schema::create('financial_transfers', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('transfer_number', 40)->unique();
            $t->foreignId('from_account_id')->constrained('financial_accounts')->restrictOnDelete();
            $t->foreignId('to_account_id')->constrained('financial_accounts')->restrictOnDelete();
            $t->unsignedBigInteger('amount_minor');
            $t->string('currency', 3)->default('AMD');
            $t->date('occurred_at');
            $t->text('notes')->nullable();
            $t->enum('status', ['pending', 'posted', 'cancelled'])->default('pending');
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('posted_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampTz('posted_at')->nullable();
            $t->string('idempotency_key', 255)->nullable()->unique();
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
            $t->index(['status', 'occurred_at'], 'financial_transfers_status_date_idx');
        });

        // ── §3 Customer profile extensions (all nullable — no backfill, no destructive) ─
        Schema::table('customer_profiles', function (Blueprint $t): void {
            $t->string('segment', 20)->nullable()->after('preferences');   // retail|wholesale|vip|business
            $t->string('lifecycle_stage', 20)->nullable()->after('segment'); // prospect|active|inactive|churned
            $t->foreignId('manager_id')->nullable()->constrained('users')->nullOnDelete()->after('lifecycle_stage');
            $t->timestampTz('last_contacted_at')->nullable()->after('manager_id');
            $t->index(['segment', 'lifecycle_stage'], 'customer_profiles_segment_idx');
            $t->index('manager_id', 'customer_profiles_manager_idx');
        });

        // ── §3 CRM notes ──────────────────────────────────────────────────────────────
        Schema::create('customer_notes', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->foreignId('author_id')->constrained('users')->restrictOnDelete();
            $t->enum('kind', ['internal', 'call', 'meeting', 'email', 'note'])->default('note');
            $t->text('body');
            $t->boolean('is_pinned')->default(false);
            $t->timestampTz('pinned_at')->nullable();
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
            $t->index(['user_id', 'kind'], 'customer_notes_user_kind_idx');
        });

        // ── §3 Customer tags + assignments ────────────────────────────────────────────
        Schema::create('customer_tags', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->string('name', 60)->unique();
            $t->string('slug', 80)->unique();
            $t->string('color', 20)->nullable();
            $t->enum('kind', ['segment', 'preference', 'custom'])->default('custom');
            $t->boolean('is_system')->default(false);
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
        });

        Schema::create('customer_tag_user', function (Blueprint $t): void {
            $t->id();
            $t->foreignId('customer_tag_id')->constrained('customer_tags')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestampTz('assigned_at')->useCurrent();
            $t->unique(['customer_tag_id', 'user_id'], 'customer_tag_user_unique');
        });

        // ── §3 Follow-up tasks ────────────────────────────────────────────────────────
        Schema::create('customer_followups', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->foreignId('assigned_to')->constrained('users')->restrictOnDelete();
            $t->foreignId('created_by')->constrained('users')->restrictOnDelete();
            $t->enum('kind', ['call', 'email', 'visit', 'quote', 'task'])->default('call');
            $t->string('subject', 180);
            $t->text('notes')->nullable();
            $t->timestampTz('due_at');
            $t->enum('status', ['open', 'in_progress', 'completed', 'cancelled'])->default('open');
            $t->timestampTz('completed_at')->nullable();
            $t->unsignedTinyInteger('priority')->default(2); // 1 low · 2 normal · 3 high
            $t->unsignedInteger('version')->default(1);
            $t->timestampsTz();
            $t->index(['assigned_to', 'status', 'due_at'], 'customer_followups_assignee_status_due_idx');
            $t->index(['user_id', 'status'], 'customer_followups_user_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_followups');
        Schema::dropIfExists('customer_tag_user');
        Schema::dropIfExists('customer_tags');
        Schema::dropIfExists('customer_notes');
        Schema::table('customer_profiles', function (Blueprint $t): void {
            $t->dropIndex('customer_profiles_segment_idx');
            $t->dropIndex('customer_profiles_manager_idx');
            $t->dropColumn(['segment', 'lifecycle_stage', 'manager_id', 'last_contacted_at']);
        });
        Schema::dropIfExists('financial_transfers');
        Schema::dropIfExists('financial_movements');
        Schema::dropIfExists('financial_categories');
    }
};
