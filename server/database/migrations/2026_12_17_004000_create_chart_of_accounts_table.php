<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8 Finance §08 — Chart of Accounts.
 *
 * A configurable, hierarchical internal operational accounting structure. This
 * is an operational ledger for management reporting — it is NOT presented as a
 * certified Armenian statutory chart of accounts (§08 / §76). Localized names
 * live as JSON (parity with payment_methods) so an admin-authored label survives
 * verbatim and never round-trips through a machine translation.
 *
 * Money convention (DATABASE_CONVENTIONS §5): the ledger itself stores no
 * balances — account balances are DERIVED from posted journal lines. Only exact
 * integer minor-unit amounts (opening reference) appear here.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('chart_of_accounts', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 40)->unique();          // natural key, e.g. "4100"
            $table->json('name_en');
            $table->json('name_hy');
            $table->json('name_ru');
            $table->string('account_class', 24);           // App\Enums\AccountClass
            $table->string('account_type', 32)->nullable(); // refined: cash|bank|receivable|payable|revenue|...
            $table->string('normal_balance', 8);            // debit|credit (PostingDirection)
            $table->foreignId('parent_id')->nullable()->constrained('chart_of_accounts')->restrictOnDelete();
            $table->string('currency', 3)->nullable();      // null = any/functional
            $table->boolean('is_system')->default(false);   // engine-mapped account, undeletable
            $table->boolean('is_postable')->default(true);  // posting eligibility (§08)
            $table->boolean('is_active')->default(true);
            $table->bigInteger('opening_balance_minor')->default(0); // reference only; posting drives truth
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['account_class', 'is_active'], 'coa_class_active_index');
            $table->index(['is_system', 'code'], 'coa_system_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('chart_of_accounts');
    }
};
