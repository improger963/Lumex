<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8 Finance §22 — Financial (settlement) accounts.
 *
 * Operational money-handling accounts the business moves funds through: cash
 * tills, bank accounts, payment-provider clearing accounts. Each maps to a
 * chart_of_accounts ledger row so its balance is DERIVED from posted journal
 * lines — never edited directly (§22 "Do not allow unrestricted direct editing
 * of financial balances"). Confidential bank identifiers stay out of public
 * projections (§25); only staff with the finance capability read them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('financial_accounts', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 40)->unique();
            $table->json('name_en');
            $table->json('name_hy');
            $table->json('name_ru');
            $table->string('kind', 24);                     // cash|bank|provider_clearing|other
            $table->string('currency', 3)->default('AMD');
            $table->foreignId('ledger_account_id')->nullable()->constrained('chart_of_accounts')->restrictOnDelete();
            $table->string('provider')->nullable();         // idram|manual for clearing accounts
            $table->string('bank_reference', 120)->nullable(); // confidential — never on a public route
            $table->string('account_holder')->nullable();
            $table->foreignId('warehouse_id')->nullable()->constrained('warehouses')->nullOnDelete(); // register location link (§23)
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['kind', 'is_active'], 'financial_accounts_kind_active_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_accounts');
    }
};
